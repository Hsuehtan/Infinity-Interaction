import {componentActivitySchema} from './component';
import {temporalSchema} from './temporal';
import { z } from 'zod';
import { achievementEffectsSchema } from './achievements';

export const presets = ['inspect', 'paint', 'form', 'place', 'sequence', 'adjust', 'review'] as const;
export const actions = [
  'open',
  'close',
  'set',
  'mark',
  'place',
  'order',
  'undo',
  'reset',
  'compare',
  'submit',
  'cancel',
  'redo',
  'exit',
] as const;
export const activityCapabilities = {
  version: 1,
  presets,
  actions,
  maxTargets: 32,
  maxOptions: 32,
  maxText: 120,
  maxExits: 12,
  timeStep: 0.01,
  maxClicks: 20,
};
const key = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,100}$/)
  .refine((k) => !(k in Object.prototype));
const label = z.string().trim().min(1).max(120);
const rect = z
  .object({
    x: z.number().min(0),
    y: z.number().min(0),
    width: z.number().positive(),
    height: z.number().positive(),
  })
  .strict()
  .refine((r) => r.x + r.width <= 1.0000001 && r.y + r.height <= 1.0000001, '热区必须位于画面内');
const guard = z
  .object({ field: key, equals: z.union([z.string().max(120), z.number(), z.boolean()]) })
  .strict();
const option = z
  .object({
    id: key,
    label,
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    assetId: z.uuid().optional(),
    transition: z.object({ assetId: z.uuid() }).strict().optional(),
  })
  .strict();
const target = z
  .object({
    id: key,
    name: label,
    rect,
    kind: z.enum([
      'inspect',
      'text',
      'number',
      'color',
      'select',
      'mark',
      'place',
      'step',
      'level',
      'display',
    ]),
    feedback: z.string().max(500),
    layer: rect.optional(),
    accept: z.array(label).min(1).max(16).optional(),
    assetId: z.uuid().optional(),
    media: z.enum(['image', 'audio', 'video']).optional(),
    when: guard.optional(),
    options: z.array(option).min(1).max(32).optional(),
    required: z.boolean().optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    maxLength: z.number().int().min(1).max(120).optional(),
    forbidden: z.array(label).max(16).optional(),
    drop: rect.optional(),
    source: z.object({ record: key, field: key, empty: label }).strict().optional(),
  })
  .strict();
const route = z
  .object({ id: key, name: label, when: guard.optional(), resume: z.boolean().optional() })
  .strict();
export const activityV1Schema = z
  .object({
    version: z.literal(1),
    preset: z.enum(presets),
    record: key,
    targets: z.array(target).min(1).max(32),
    minimum: z.number().int().min(0).optional(),
    sequence: z.array(key).min(1).max(32).optional(),
    compareTo: key.optional(),
    exits: z.array(route).min(1).max(12),
    cancel: route.optional(),
    escape: route.optional(),
    effects: achievementEffectsSchema.optional(),
    milestone: key.optional(),
    submitLabel: label.optional(),
  })
  .strict()
  .superRefine((a, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    const fields = new Map(a.targets.map((t) => [t.id, t]));
    if (fields.size !== a.targets.length) issue(['targets'], '目标 ID 重复');
    if ((a.minimum ?? 0) > a.targets.filter((t) => t.kind !== 'display').length)
      issue(['minimum'], '查看数量超过目标数');
    const conditionalGroups = new Map<string, Map<unknown, number>>();
    for (const t of a.targets)
      if (t.when && t.kind !== 'display') {
        const group = conditionalGroups.get(t.when.field) ?? new Map();
        group.set(t.when.equals, (group.get(t.when.equals) ?? 0) + 1);
        conditionalGroups.set(t.when.field, group);
      }
    const feasible =
      a.targets.filter((t) => !t.when && t.kind !== 'display').length +
      [...conditionalGroups.values()].reduce((sum, g) => sum + Math.max(...g.values()), 0);
    if ((a.minimum ?? 0) > feasible) issue(['minimum'], '互斥条件下无法达到数量要求');
    if (a.compareTo === a.record) issue(['compareTo'], '不能引用自身记录');
    if (a.sequence?.some((k) => fields.get(k)?.kind !== 'step'))
      issue(['sequence'], '顺序目标不存在或类型不符');
    const validGuard = (g: z.infer<typeof guard>) => {
      const t = fields.get(g.field);
      if (!t) return false;
      if (['color', 'select', 'level'].includes(t.kind)) return t.options?.some((o) => o.id === g.equals);
      if (t.kind === 'text')
        return typeof g.equals === 'string' && [...g.equals].length <= (t.maxLength ?? 120);
      if (t.kind === 'number' || t.kind === 'place')
        return (
          typeof g.equals === 'number' &&
          g.equals >= (t.min ?? (t.kind === 'place' ? 1 : -1e9)) &&
          g.equals <= (t.max ?? 1e9) &&
          (t.kind !== 'place' || Number.isInteger(g.equals))
        );
      return (t.kind === 'step' || t.kind === 'inspect') && g.equals === true;
    };
    if (a.escape?.resume || a.escape?.when || a.cancel?.when)
      issue(['escape'], '退出需无条件跳转，取消无需条件');
    if (a.sequence && new Set(a.sequence).size !== a.sequence.length) issue(['sequence'], '顺序对象不能重复');
    a.targets.forEach((t, i) => {
      const fail = (field: string, message: string) => issue(['targets', i, field], message);
      if (t.when && !validGuard(t.when)) fail('when', '条件类型或值与目标不匹配');
      if (t.source && t.kind !== 'display') fail('source', '只有回显对象可读取外部字段');
      if (
        t.accept &&
        t.kind === 'place' &&
        !t.accept.some((v) => Number.isInteger(+v) && +v >= 1 && +v <= (t.max ?? 0))
      )
        fail('accept', '放置数量不可能达到');
      if (
        t.accept &&
        t.kind === 'number' &&
        !t.accept.some((v) => Number.isFinite(+v) && +v >= (t.min ?? -1e9) && +v <= (t.max ?? 1e9))
      )
        fail('accept', '接受值超出范围');
      if (
        t.accept &&
        ['select', 'level'].includes(t.kind) &&
        !t.options?.some((o) => t.accept?.includes(o.id))
      )
        fail('accept', '接受值与选项不匹配');
      if (t.accept && !['text', 'number', 'select', 'level', 'place'].includes(t.kind))
        fail('accept', '目标不能使用值校验');
      if (t.kind === 'display' && t.required) fail('required', '显示结果不能要求输入');
      if (t.kind === 'step' && !a.sequence?.includes(t.id)) fail('sequence', '请指定顺序');
      if (t.media && !t.assetId) fail('assetId', '请选择素材');
      if (t.source?.record === a.record) fail('source', '循环读取自身');
      if (t.kind === 'display' && !t.source) fail('source', '请选择来源字段');
      if (t.options?.some((o) => o.transition && (t.kind !== 'place' || !t.layer || !o.assetId)))
        fail('options', '放置动画需要画面区域与对应的状态图');
      if (t.kind === 'place' && !t.drop) fail('drop', '请设置放置区域');
      if (['color', 'select', 'level'].includes(t.kind) && !t.options) fail('options', '请设置选项');
      if (t.options && new Set(t.options.map((o) => o.id)).size !== t.options.length)
        fail('options', '选项重复');
      if (t.min !== undefined && t.max !== undefined && t.min > t.max) fail('min', '数值区间无效');
      if (t.kind === 'place' && (!Number.isInteger(t.max) || !t.max || t.max < 1 || t.max > 100))
        fail('max', '放置次数需在 1–100 内');
      const seen = new Set([t.id]);
      let next = t.when;
      while (next) {
        if (seen.has(next.field) || !fields.has(next.field)) {
          fail('when', '条件循环或目标缺失');
          break;
        }
        seen.add(next.field);
        next = fields.get(next.field)?.when;
      }
    });
    const routes = [...a.exits,
  a.cancel, a.escape].filter(Boolean);
    if (routes.length > 12) issue(['exits'], '含取消和退出在内最多 12 个出口');
    if (new Set(routes.map((r) => r?.id)).size !== routes.length) issue(['exits'], '出口 ID 重复');
    a.exits.forEach((r, i) => {
      if (r.when && !validGuard(r.when)) issue(['exits', i, 'when'], '条件目标不存在');
      if (Boolean(r.when) === (i === a.exits.length - 1)) issue(['exits', i], '仅最后一个出口为无条件兜底');
    });
  });
export const activitySchema=z.union([activityV1Schema,componentActivitySchema,temporalSchema]);
export type ActivityV1=z.infer<typeof activityV1Schema>;
export type Activity = z.infer<typeof activitySchema>;
export type ActivityTarget = ActivityV1['targets'][number];
export const activityRoutes = (a: Activity): ActivityV1["exits"] => [
  ...a.exits,
  ...(a.version===2 && a.timeout?[a.timeout]:[]),
  ...('cancel' in a && a.cancel ? [a.cancel] : []),
  ...(a.escape ? [a.escape] : []),
];
export const activityAssets = (a: Activity) =>
  a.version===2 ? a.kind==='component'? Object.entries(a.resources).map(([k,r])=>({id:r.assetId,type:a.manifest.resources[k].type})):a.targets.flatMap(t=>t.assetId?[{id:t.assetId,type:'audio'}]:[]) :
  a.targets.flatMap((t) => [
    ...(t.assetId ? [{ id: t.assetId, type: t.media ?? 'image' }] : []),
    ...(t.options ?? []).flatMap((o) => (o.assetId ? [{ id: o.assetId, type: 'image' }] : [])),
    ...(t.options ?? []).flatMap((o) => (o.transition ? [{ id: o.transition.assetId, type: 'video' }] : [])),
  ]);
export function defaultActivity(record: string): ActivityV1 {
  return {
    version: 1,
    preset: 'inspect',
    record,
    minimum: 1,
    targets: [
      {
        id: 'photo',
        kind: 'inspect',
        name: '查看照片',
        feedback: '已查看照片',
        rect: { x: 0.12, y: 0.3, width: 0.26, height: 0.22 },
      },
      {
        id: 'sound',
        kind: 'inspect',
        name: '试听',
        feedback: '已查验声音',
        rect: { x: 0.58, y: 0.3, width: 0.26, height: 0.22 },
      },
    ],
    exits: [{ id: 'done', name: '继续', resume: true }],
  };
}

export function activityReferences(nodes: import('../app/_types').AppNode[], visibleOnly = false) {
  const issues: { code: string; message: string; nodeId: string; clipId: string; severity: 'error' }[] = [];
  const records = new Map<string, { a: Activity; nodeId: string; clipId: string }>();
  const report = (nodeId: string, clipId: string, message: string) =>
    issues.push({ nodeId, clipId, code: 'ACTIVITY_BINDING', severity: 'error', message });
  for (const n of nodes) {
    let escape = false;
    for (const track of n.data.timeline?.tracks ?? [])
      for (const clip of track.clips) {
        if (
          clip.type !== 'button' ||
          !clip.activity ||
          (visibleOnly && (track.hidden || clip.hidden || clip.enabled === false))
        )
          continue;
        const parsed = activitySchema.safeParse(clip.activity);
        if (!parsed.success) continue;
        const a = parsed.data;
        if (records.has(a.record)) report(n.id, clip.id, '结果键重复 ' + a.record);
        if (a.escape && escape) report(n.id, clip.id, '场景只能设置一个常驻退出');
        if (a.escape) escape = true;
        records.set(a.record, { a, nodeId: n.id, clipId: clip.id });
      }
  }
  const visited = new Set<string>();
  function visit(id: string, stack: Set<string>) {
    const entry = records.get(id);
    if (!entry || visited.has(id)) return;
    const { a, nodeId, clipId } = entry;
    if (stack.has(id)) {
      report(nodeId, clipId, '结果绑定循环 ' + id);
      return;
    }
    stack.add(id);
    if(a.version===2){
      if(a.kind==='component'){
        if(a.reviewOf){
          const source=records.get(a.reviewOf)?.a;
          if(source?.version!==2||source.kind!=='component'||source.digest!==a.digest||source.reviewOf)report(nodeId,clipId,'回看包或版本不匹配 '+a.reviewOf);
          visit(a.reviewOf,stack);
        }
        for(const [name,ref] of Object.entries(a.inputs)){
          const from=records.get(ref.record)?.a;
          if(from?.version!==2||from.kind!=='component'||!from.manifest.outputs[ref.field]||from.reviewOf)report(nodeId,clipId,'输入引用失效 '+name);
          else {
            const output=from.manifest.outputs[ref.field],input=a.manifest.inputs?.[name];
            if(!input||output.type!==input.type||
              (input.type==='enum'&&output.type==='enum'&&output.values.some(v=>!input.values.includes(v)))||
              (input.type==='number'&&output.type==='number'&&(output.min<input.min||output.max>input.max)))
              report(nodeId,clipId,'输入类型或范围不匹配 '+name);
          }
          visit(ref.record,stack);
        }
      }
      stack.delete(id);visited.add(id);return;
    }
    const original = a.compareTo && records.get(a.compareTo)?.a;
    if (a.compareTo) {
      if (
        !original || original.version!==1 ||
        !a.targets.some((t) => t.kind === 'color') ||
        a.targets.some(
          (t) =>
            t.kind === 'color' &&
            !original.targets.some(
              (s) =>
                s.kind === 'color' &&
                s.id === t.id &&
                s.options?.every((o) => t.options?.some((v) => v.id === o.id)),
            ),
        )
      )
        report(nodeId, clipId, '对照原稿或颜色字段不匹配 ' + a.compareTo);
      visit(a.compareTo, stack);
    }
    for (const t of a.targets)
      if (t.source) {
        const source = t.source;
        const src=records.get(source.record)?.a;
        if (src?.version!==1||!src.targets.some((x) => x.id === source.field && x.kind !== 'display'))
          report(nodeId, clipId, t.name + ' 引用失效 ' + source.record + '/' + source.field);
        visit(source.record, stack);
      }
    stack.delete(id);
    visited.add(id);
  }
  for (const k of records.keys()) visit(k, new Set());
  return issues;
}
