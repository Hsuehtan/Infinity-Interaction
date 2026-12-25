import { normalizeDocument } from './normalize-interactions';
import type { PlaybackSnapshot } from './publishing';
import { interactionGroups } from './parallel.mjs';
import { accepts } from './component';
// Shared with the synthetic MCP runner. Contains no browser persistence or personal data.
import { z } from 'zod';
import {
  getTimelineDuration,
  type RuntimeSnapshot,
  type RuntimeProgram,
} from '../app/_utils/graphRuntime';
import type { AppNode } from '../app/_types';
import { windowPolicy, type CheckpointPolicy } from './checkpoint-policy';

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
    records: z.record(id, z.object({ count: z.number().int().positive(), values, exit:id.optional() }).strict()),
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
        s.activity?.members?.some((m) => m.clipId === rule.clipId) ||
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

function safeRecords(
  program: RuntimeProgram,
  policy: CheckpointPolicy,
  records: RuntimeSnapshot['records'],
) {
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
              schema.type!=='text' && accepts(schema, value) &&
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
              if (typeof value === 'string' && target.options?.some((o) => !o.disabled && o.id === value))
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
        [...a.targets, ...a.exits].some(
          (t) => t.when && record.values[t.when.field] !== safe[t.when.field],
        )
      )
        throw new Error('分流依赖不可保存的输入，请从上一检查点重新填写。');
      result[a.record] = { count: record.count, values: safe,
        ...(a.version===2&&a.kind==='component'&&a.manifest.sdkMajor===2&&!sensitive&&record.exit&&a.exits.some(r=>r.id===record.exit)?{exit:record.exit}:{}) };
    }
  return result;
}

function location(policy: CheckpointPolicy, s: RuntimeSnapshot, prev?: RuntimeSnapshot) {
  const moved = prev && prev.history.length !== s.history.length;
  const finished = s.status === 'ended' || s.currentNode?.type === 'end';
  const clip =
    prev &&
    buttons(prev.currentNode).find(
      (c) => !prev.passed?.[prev.history.length + ':' + c.id] && s.passed?.[prev.history.length + ':' + c.id],
    );
  if (finished) {
    if (prev?.status === 'ended' || prev?.currentNode?.type === 'end') return;
    return { kind: 'completed' as const, mode: policy.completed, time: 0 };
  }
  if (clip && prev?.currentNode) {
    const { mode, origin } = windowPolicy(policy, prev.currentNode, clip, 'after');
    if (mode !== 'off')
      return {
        kind: moved ? ('transition' as const) : ('after' as const),
        mode,
        time: s.timelineTime,
        origin,
      };
  }
  const active = buttons(s.currentNode).find(c=>s.activity?.clipId===c.id);
  if (active && s.currentNode && (moved || !prev?.activity || prev.activity.clipId !== active.id)) {
    const { mode, origin, start, sensitive } = windowPolicy(policy, s.currentNode, active, 'before');
    if (mode !== 'off' && !sensitive) return { kind: 'before' as const, mode, time: start, origin };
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
    const bypass = new Set<string>();
    for (const group of interactionGroups(n.data.timeline)) {
      if (group.clips.length < 2) continue;
      const flags = group.clips.map((c) => Boolean(p.passed[i + 1 + ':' + c.id]));
      check(flags.every((flag) => flag === flags[0]));
      // The screen can be skipped, but a successful submit writes every record
      // (including empty optional inputs) in the same visit.
      const counts = group.clips.map((c) => p.records[c.activity!.record]?.count ?? 0);
      check(counts.every((count) => count === counts[0]));
      if (
        group.clips.some((c) => c.activity?.version === 1 && (c.activity.escape || c.activity.cancel))
      ) {
        for (const c of group.clips) bypass.add(c.id);
      }
    }
    for (const c of buttons(n)) {
      const key = i + 1 + ':' + c.id;
      if (c.activity) {
        passed.add(key);
        if (p.passed[key]) {
          const activity = c.activity;
          records.add(activity.record);
          // A bypass may legitimately have no submitted result. A mandatory path cannot.
          if (activity.version === 1 && !activity.escape && !activity.cancel && !bypass.has(c.id))
            check(Object.hasOwn(p.records, activity.record));
          settled.add('activity:' + key);
          if (c.activity.milestone) settled.add('milestone:' + c.activity.milestone);
        }
      }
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
    const window = windowPolicy(
      policy,
      nodes.get(origin.nodeId)!,
      c,
      p.kind === 'before' ? 'before' : 'after',
    );
    check(window.mode !== 'off');
    if (p.kind === 'before') {
      check(!window.sensitive && p.timelineTime === window.start && !p.passed[visit + ':' + c.id]);
    } else {
      check(p.passed[visit + ':' + c.id]);
      check(
        p.kind === 'transition'
          ? p.timelineTime === 0
          : p.timelineTime >= c.startTime && p.timelineTime <= c.startTime + c.duration,
      );
    }
  }
  check(Object.keys(p.passed).every((k) => passed.has(k)));
  if (node) {
    const starts = new Map(
      interactionGroups(node.data.timeline).flatMap((g) => g.clips.map((c) => [c.id, g.start] as const)),
    );
    for (const c of buttons(node))
      if (c.activity && (starts.get(c.id) ?? c.startTime) < p.timelineTime)
        check(p.passed[path.length + ':' + c.id]);
  }
  const safe = safeRecords(program, policy, p.records);
  for (const [key, record] of Object.entries(p.records)) {
    check(records.has(key) && Object.hasOwn(safe, key) && record.count <= path.length);
    check(record.exit===safe[key].exit);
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
      Object.keys(a.values).length === defs.length &&
        Object.keys(a.settled).every((k) => settled.has(k)),
    );
    check(Object.keys(a.achieved).every((k) => Object.hasOwn(a.values, k)));
    for (const d of defs) {
      const v = a.values[d.id];
      check(v >= d.min && v <= d.max && (v < d.target || a.achieved[d.id]));
    }
  }
  return p;
}

// Only called after both the original release digest and the slot checksum match.
// Old buttons stored visit:group or visit:clip, not a submitted record. The next
// scene can identify an answer only when exactly one old outlet leads there.
export function upgradeCheckpoint(
  original: PlaybackSnapshot,
  program: RuntimeProgram,
  policy: CheckpointPolicy,
  input: unknown,
) {
  const p=pointSchema.parse(input);
  const mapping=new Map<string,ReadonlyMap<string,string>>();
  normalizeDocument(original,(node, ids)=>mapping.set(node,ids));
  if(p.origin){
    const id=mapping.get(p.origin.nodeId)?.get(p.origin.clipId);
    if(id)p.origin.clipId=id;
  }
  const flags=p.achievements?.settled;
  for(const [i,nodeId] of p.history.entries()){
    const ids=mapping.get(nodeId);
    if(!ids)continue;
    const legacy=buttons(original.graph.nodes.find(n=>n.id===nodeId));
    const modern=buttons(program.graph.nodes.find(n=>n.id===nodeId));
    const destination=p.history[i+1];
    for(const id of new Set(ids.values())){
      const members=legacy.filter(c=>ids.get(c.id)===id);
      if(!members.length)continue;
      const oldKey=(i+1)+':'+(members[0].choiceGroupId||members[0].id);
      // Without an achievement system the previous runtime stored no settled
      // flags. A transition origin still uniquely identifies the source clip.
      const explicit=!flags && p.kind==='transition' && i===p.history.length-2 &&
        p.origin?.nodeId===nodeId && p.origin.clipId===id;
      if(!flags?.[oldKey]&&!explicit)continue;
      const clip=modern.find(c=>c.id===id);
      const a=clip?.activity;
      check(a&&destination);
      const routes=program.graph.edges.filter(e=>e.source===nodeId&&e.target===destination&&
        e.sourceHandle?.startsWith('activity:'+id+':'));
      check(routes.length===1);
      const exit=routes[0].sourceHandle!.slice(('activity:'+id+':').length);
      const values:Checkpoint['records'][string]['values']={};
      if(a.version===1){
        const t=a.targets[0];
        if(t.kind==='select'){
          check(t.options?.some(o=>o.id===exit&&!o.disabled));
          values[t.id]=exit;
        }else{
          check(t.kind==='inspect'&&t.id===exit);
          values[t.id]=true;
        }
      }else {
        check(a.kind==='native');
        if(exit!==a.timeout?.id){
          check(a.targets.some(t=>t.id===exit&&!t.disabled));
          values[exit]=true;
        }
      }
      const key=(i+1)+':'+id;
      check(!p.passed[key]&&!flags?.['activity:'+key]);
      if(flags){
        delete flags[oldKey];
        flags['activity:'+key]=true;
      }
      p.passed[key]=true;
      const sensitive=policy.clips?.some(c=>c.nodeId===nodeId&&c.clipId===id&&c.sensitive);
      p.records[a.record]={count:(p.records[a.record]?.count??0)+1,values:sensitive?{}:values};
    }
  }
  if(!original.achievements && !p.achievements && program.achievementSystem?.definitions.length===0)
    p.achievements={values:{},settled:{},achieved:{}};
  return validateCheckpoint(program,policy,p);
}
