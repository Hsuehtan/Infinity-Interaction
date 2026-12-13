import { accepts } from './component';
// Shared with the synthetic MCP runner. Contains no browser persistence or personal data.
import { z } from 'zod';
import { getTimelineDuration, type RuntimeSnapshot, type RuntimeProgram } from '../app/_utils/graphRuntime';
import type { AppNode } from '../app/_types';
import type { CheckpointPolicy } from './checkpoint-policy';

export const maxCheckpointBytes = 256 * 1024;
const id = z
  .string()
  .min(1)
  .max(100)
  .refine((s) => !(s in Object.prototype));
const flags = z.record(
  z
    .string()
    .min(1)
    .max(240)
    .refine((s) => !(s in Object.prototype)),
  z.literal(true),
);
const values = z.record(id, z.union([id, z.boolean(), z.number(), z.array(id).max(32)]));
const pointSchema = z
  .object({
    format: z.literal(1),
    kind: z.enum(['entry', 'before', 'after', 'transition', 'completed']),
    currentNodeId: id.nullable(),
    timelineTime: z.number().min(0).max(86400),
    history: z.array(id).min(1),
    origin: z.object({ nodeId: id, clipId: id }).strict().optional(),
    passed: flags,
    records: z.record(id, z.object({ count: z.number().int().positive(), values }).strict()),
    achievements: z
      .object({ values: z.record(id, z.number()), achieved: flags, settled: flags })
      .strict()
      .optional(),
  })
  .strict();
export type Checkpoint = z.infer<typeof pointSchema>;
type Capture = { mode: 'auto' | 'manual'; point: Checkpoint };
const buttons = (node?: AppNode | null) =>
  node?.data.timeline?.tracks
    .flatMap((t) =>
      t.type === 'interaction' && !t.hidden
        ? t.clips.filter((c) => c.type === 'button' && c.enabled !== false && !c.hidden)
        : [],
    )
    .filter((c) => c.type === 'button') ?? [];
type Clip = ReturnType<typeof buttons>[number];

export function saveBlocked(policy: CheckpointPolicy, s: RuntimeSnapshot) {
  return (
    !!s.practice ||
    !policy.enabled ||
    !!policy.clips?.some((rule) => {
      if (!rule.sensitive || rule.nodeId !== s.currentNodeId) return false;
      return (
        s.activity?.clipId === rule.clipId ||
        buttons(s.currentNode).some(
          (c) =>
            c.id === rule.clipId &&
            s.timelineTime >= c.startTime &&
            s.timelineTime < c.startTime + c.duration &&
            !s.passed?.[s.history.length + ':' + c.id],
        )
      );
    })
  );
}

function safeRecords(program: RuntimeProgram, policy: CheckpointPolicy, records: RuntimeSnapshot['records']) {
  const result: Checkpoint['records'] = {};
  for (const node of program.graph.nodes)
    for (const clip of buttons(node)) {
      const a = clip.activity;
      if (!a || !Object.hasOwn(records ?? {}, a.record)) continue;
      const record = records![a.record];
      const safe: Checkpoint['records'][string]['values'] = {};
      const sensitive = policy.clips?.some(
        (r) => r.nodeId === node.id && r.clipId === clip.id && r.sensitive,
      );
      if (a.version === 2 && a.kind === 'component') {
        if (!sensitive)
          for (const [key, schema] of Object.entries(a.manifest.outputs)) {
            const value = record.values[key];
            if (
              accepts(schema, value) &&
              (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string')
            )
              safe[key] = value;
          }
      } else if (a.version === 2) {
        if (!sensitive) for (const t of a.targets) if (record.values[t.id] === true) safe[t.id] = true;
      } else
        for (const target of a.targets) {
          const value = record.values[target.id];
          if (value === undefined || sensitive) continue;

          switch (target.kind) {
            case 'inspect':
            case 'step':
              if (value === true) safe[target.id] = true;
              break;
            case 'number':
            case 'place':
              if (
                typeof value === 'number' &&
                Number.isFinite(value) &&
                value >= (target.min ?? (target.kind === 'place' ? 1 : -1e9)) &&
                value <= (target.max ?? 1e9) &&
                (target.kind !== 'place' || Number.isInteger(value))
              )
                safe[target.id] = value;
              break;
            case 'select':
            case 'level':
            case 'color':
              if (typeof value === 'string' && target.options?.some((o) => o.id === value))
                safe[target.id] = value;
              break;
            // Text, pointer coordinates, paths and display-only fields never enter the slot.
          }
        }
      if (
        a.version === 1 &&
        !sensitive &&
        a.sequence &&
        JSON.stringify(record.values.$order) === JSON.stringify(a.sequence)
      )
        safe.$order = [...a.sequence];
      // The reducer re-evaluates these guards on review. Redaction cannot select a different route.
      if (
        a.version === 1 &&
        [...a.targets, ...a.exits].some((t) => t.when && record.values[t.when.field] !== safe[t.when.field])
      )
        throw new Error('分流依赖不可保存的输入，请从上一检查点重新填写。');
      result[a.record] = { count: record.count, values: safe };
    }
  return result;
}

function location(policy: CheckpointPolicy, s: RuntimeSnapshot, prev?: RuntimeSnapshot) {
  const moved = prev && prev.history.length !== s.history.length;
  const finished = s.status === 'ended' || s.currentNode?.type === 'end';
  const clip =
    prev &&
    buttons(prev.currentNode).find(
      (c) =>
        (!prev.passed?.[prev.history.length + ':' + c.id] && s.passed?.[prev.history.length + ':' + c.id]) ||
        (moved && s.lastTransition?.outputId.startsWith('button:' + c.id + ':')),
    );
  if (finished) {
    if (prev?.status === 'ended' || prev?.currentNode?.type === 'end') return;
    return { kind: 'completed' as const, mode: policy.completed, time: 0 };
  }
  if (clip && prev?.currentNodeId) {
    const origin = { nodeId: prev.currentNodeId, clipId: clip.id };
    const rule = policy.clips?.find((c) => c.nodeId === origin.nodeId && c.clipId === origin.clipId);
    const mode = rule?.after ?? policy.after;
    if (mode !== 'off')
      return {
        kind: moved ? ('transition' as const) : ('after' as const),
        mode,
        time: s.timelineTime,
        origin,
      };
  }
  const active = buttons(s.currentNode).find(
    (c) =>
      s.activity?.clipId === c.id ||
      (!c.activity &&
        s.timelineTime >= c.startTime &&
        s.timelineTime < c.startTime + c.duration &&
        (!prev || moved || prev.timelineTime < c.startTime)),
  );
  if (active && s.currentNodeId && (moved || !prev?.activity || prev.activity.clipId !== active.id)) {
    const rule = policy.clips?.find((c) => c.nodeId === s.currentNodeId && c.clipId === active.id);
    const mode = rule?.before ?? policy.before;
    if (mode !== 'off')
      return {
        kind: 'before' as const,
        mode,
        time: active.startTime,
        origin: { nodeId: s.currentNodeId, clipId: active.id },
      };
  }
  if ((!prev || moved) && s.timelineTime === 0) {
    const mode = policy.scenes?.find((c) => c.nodeId === s.currentNodeId)?.entry ?? policy.entry;
    return { kind: 'entry' as const, mode, time: 0 };
  }
}
export function captureCheckpoint(
  program: RuntimeProgram,
  policy: CheckpointPolicy,
  s: RuntimeSnapshot,
  prev?: RuntimeSnapshot,
): Capture | null {
  if (saveBlocked(policy, s)) return null;
  const selected = location(policy, s, prev);
  if (!selected || selected.mode === 'off') return null;
  const a = s.achievements;
  const point: Checkpoint = {
    format: 1,
    kind: selected.kind,
    currentNodeId: s.currentNodeId,
    history: [...s.history],
    timelineTime: selected.time,
    ...('origin' in selected && selected.origin ? { origin: selected.origin } : {}),
    passed: { ...s.passed },
    records: safeRecords(program, policy, s.records),
    ...(a
      ? {
          achievements: {
            values: { ...a.values },
            achieved: Object.fromEntries(
              Object.keys(a.achieved)
                .filter((k) => a.achieved[k])
                .map((k) => [k, true as const]),
            ),
            settled: Object.fromEntries(
              Object.keys(a.settled)
                .filter((k) => a.settled[k])
                .map((k) => [k, true as const]),
            ),
          },
        }
      : {}),
  };
  return { mode: selected.mode, point: validateCheckpoint(program, policy, point) };
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('此进度与作品或检查点不符，无法继续。');
}
export function validateCheckpoint(program: RuntimeProgram, policy: CheckpointPolicy, input: unknown) {
  check(policy.enabled);
  const parsed = pointSchema.safeParse(input);
  check(parsed.success);
  const p = parsed.data;
  const nodes = new Map(program.graph.nodes.map((n) => [n.id, n]));
  const path = p.history;
  check(path[0] === program.entryNodeId);
  const settled = new Set<string>(),
    passed = new Set<string>(),
    records = new Set<string>();
  const links = new Set(program.graph.edges.map((e) => JSON.stringify([e.source, e.target])));
  for (const [i, nodeId] of path.entries()) {
    const n = nodes.get(nodeId);
    check(n && (!i || links.has(JSON.stringify([path[i - 1], nodeId]))));
    for (const c of buttons(n)) {
      const key = i + 1 + ':' + c.id;
      if (c.activity) {
        passed.add(key);
        if (p.passed[key]) {
          const activity = c.activity;
          records.add(activity.record);
          // A bypass may legitimately have no submitted result. A mandatory path cannot.
          if (activity.version === 1 && !activity.escape && !activity.cancel)
            check(Object.hasOwn(p.records, activity.record));
          settled.add('activity:' + key);
          if (c.activity.milestone) settled.add('milestone:' + c.activity.milestone);
        }
      } else settled.add(i + 1 + ':' + (c.choiceGroupId || c.id));
    }
  }
  const node = p.currentNodeId ? nodes.get(p.currentNodeId) : undefined;
  check(p.currentNodeId === null || p.currentNodeId === path.at(-1));
  check((p.kind === 'completed') === (p.currentNodeId === null || node?.type === 'end'));
  check(p.timelineTime <= (node ? getTimelineDuration(node) : 0));
  if (p.kind === 'entry' || p.kind === 'completed') {
    check(!p.origin && p.timelineTime === 0);
    check(
      p.kind === 'completed'
        ? policy.completed !== 'off'
        : (policy.scenes?.find((s) => s.nodeId === p.currentNodeId)?.entry ?? policy.entry) !== 'off',
    );
  } else {
    const origin = p.origin;
    check(origin);
    const visit = path.length - (p.kind === 'transition' ? 1 : 0);
    const c: Clip | undefined = buttons(nodes.get(origin.nodeId)).find((c) => c.id === origin.clipId);
    check(c && path[visit - 1] === origin.nodeId);
    const rule = policy.clips?.find((r) => r.nodeId === origin.nodeId && r.clipId === origin.clipId);
    if (p.kind === 'before') {
      check(
        !rule?.sensitive &&
          (rule?.before ?? policy.before) !== 'off' &&
          p.timelineTime === c.startTime &&
          !p.passed[visit + ':' + c.id],
      );
    } else {
      check((rule?.after ?? policy.after) !== 'off' && (!c.activity || p.passed[visit + ':' + c.id]));
      check(
        p.kind === 'transition'
          ? p.timelineTime === 0
          : p.timelineTime >= c.startTime && p.timelineTime <= c.startTime + c.duration,
      );
    }
  }
  check(Object.keys(p.passed).every((k) => passed.has(k)));
  if (node)
    for (const c of buttons(node))
      if (c.activity && c.startTime < p.timelineTime) check(p.passed[path.length + ':' + c.id]);
  const safe = safeRecords(program, policy, p.records);
  for (const [key, record] of Object.entries(p.records)) {
    check(records.has(key) && Object.hasOwn(safe, key) && record.count <= path.length);
    const values = safe[key].values;
    check(Object.keys(record.values).every((k) => Object.hasOwn(values, k)));
    for (const n of program.graph.nodes)
      for (const c of buttons(n)) {
        const a = c.activity;
        if (
          !a ||
          a.record !== key ||
          a.version !== 1 ||
          policy.clips?.some((r) => r.nodeId === n.id && r.clipId === c.id && r.sensitive)
        )
          continue;
        // Required numeric or enumerated answers must never be fabricated on recovery.
        for (const t of a.targets)
          if (
            t.required &&
            !['text', 'mark'].includes(t.kind) &&
            (!t.when || values[t.when.field] === t.when.equals)
          )
            check(values[t.id] !== undefined);
      }
  }
  const a = p.achievements;
  check(!!program.achievementSystem === !!a);
  if (a) {
    const defs = program.achievementSystem!.definitions;
    check(
      Object.keys(a.values).length === defs.length && Object.keys(a.settled).every((k) => settled.has(k)),
    );
    check(Object.keys(a.achieved).every((k) => Object.hasOwn(a.values, k)));
    for (const d of defs) {
      const v = a.values[d.id];
      check(v >= d.min && v <= d.max && (v < d.target || a.achieved[d.id]));
    }
  }
  return p;
}
