import { hitSchema, targetStyleSchema } from './interaction-appearance';
export { hitSchema, targetStyleSchema } from './interaction-appearance';
import { hitConflict } from './hit.mjs';
import { componentActivitySchema } from './component';
import { temporalSchema, interactionKeyframes } from './temporal';
import { z } from 'zod';
import { localAssetId } from './local-asset';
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
export const primitiveCapabilities = {
  version: 2,
  targets: ['inspect', 'text', 'number', 'select', 'place', 'step', 'mark', 'display'],
  shapes: ['rect', 'ellipse', 'polygon'],
  states: ['normal', 'hover', 'pressed', 'done', 'focus', 'disabled'],
  completion: ['auto', 'submit'],
  maxPoints: 64,
} as const;
export const activityCapabilities = {
  primitives: primitiveCapabilities,
  version: 1,

  actions,
  maxTargets: 32,
  maxOptions: 32,
  maxText: 120,
  maxExits: 35,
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
    effects: achievementEffectsSchema.optional(),
    authorAlias: z.string().max(120).optional(),
    keyframes: interactionKeyframes.optional(),
    disabled:z.boolean().optional(),
    style: targetStyleSchema.optional(),
    backgroundImageAssetId: localAssetId.optional(),
    id: key,
    rect: rect.optional(),
    hit: hitSchema.optional(),
    label,
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    assetId: localAssetId.optional(),
    transition: z.object({ assetId: localAssetId }).strict().optional(),
  })
  .strict();
const target = z
  .object({
    keyframes: interactionKeyframes.optional(),
    id: key,
    name: label,
    label: z.string().max(120).optional(),
    errorHint: z.string().max(120).optional(),
    hint: z.string().max(120).optional(),
    disabled: z.boolean().optional(),
    style: targetStyleSchema.optional(),
    backgroundImageAssetId: localAssetId.optional(),
    hit: hitSchema.optional(),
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
    detail: z.boolean().optional(),
    layout: z.enum(['text','objects']).optional(),
    requiredCount: z.number().int().min(1).max(100).optional(),
    layer: rect.optional(),
    accept: z.array(label).min(1).max(16).optional(),
    assetId: localAssetId.optional(),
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
    preset: z.enum(presets).optional(),
    completion: z.enum(['auto', 'submit']).optional(),
    record: key,
    targets: z.array(target).min(1).max(32),
    minimumMode: z.literal('count').optional(),
    minimum: z.number().int().min(0).optional(),
    sequence: z.array(key).min(1).max(32).optional(),
    compareTo: key.optional(),
    exits: z.array(route).min(1).max(35),
    cancel: route.optional(),
    escape: route.optional(),
    effects: achievementEffectsSchema.optional(),
    milestone: key.optional(),
    submitStyle: targetStyleSchema.optional(),
    submitLabel: label.optional(),
  })
  .strict()
  .superRefine((a, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    const fields = new Map(a.targets.map((t) => [t.id, t]));
    if (fields.size !== a.targets.length) issue(['targets'], '目标 ID 重复');
    if ((a.minimum ?? 0) > a.targets.filter((t) => !t.disabled && t.kind !== 'display').length)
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
    const allVisible = !a.preset && !a.minimumMode && a.minimum === a.targets.filter(t=>!t.disabled && t.kind!=='display').length;
    if (!allVisible && (a.minimum ?? 0) > feasible) issue(['minimum'], '互斥条件下无法达到数量要求');
    if (a.compareTo === a.record) issue(['compareTo'], '不能引用自身记录');
    if (a.sequence?.some((k) => fields.get(k)?.kind !== 'step'))
      issue(['sequence'], '顺序目标不存在或类型不符');
    const validGuard = (g: z.infer<typeof guard>) => {
      const t = fields.get(g.field);
      if (!t) return false;
      if (['color', 'select', 'level'].includes(t.kind))
        return t.options?.some((o) => o.id === g.equals);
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
    if (a.sequence && new Set(a.sequence).size !== a.sequence.length)
      issue(['sequence'], '顺序对象不能重复');
    const zones = (t: (typeof a.targets)[number]) =>
      t.layout!=='text' && t.options?.some((o) => o.rect)
        ? t.options.flatMap((o) => (!o.disabled && o.rect ? [{ rect: o.rect, hit: o.hit }] : []))
        : t.kind === 'place' && t.drop
          ? [t, { rect: t.drop }]
          : [t];
    if (a.compareTo && !a.targets.some(t=>t.kind==='color')) issue(['compareTo'],'只有配色结果可比较');
    a.targets.forEach((t, i) => {
      const fail = (field: string, message: string) => issue(['targets', i, field], message);
      if(t.layout && t.kind!=='select')fail('layout','只有普通选择可以切换排列');
      if (t.layout==='objects' || (t.layout!=='text' && t.options?.some((o) => o.hit || o.rect))) {
        if (t.kind !== 'select' || !t.options?.every((o) => o.rect))
          fail('options', '请为普通选择的每个选项都圈定区域');
        const parts = zones(t);
        if (parts.some((x, j) => parts.slice(0, j).some((y) => hitConflict(x, y))))
          fail('options', '选项操作区域不能重叠');
      }
      if (!a.preset && t.kind === 'level') fail('kind', '请用普通选择绑定选项');
      if (t.disabled && (t.required || t.requiredCount || t.accept || a.sequence?.includes(t.id)))
        fail('disabled', '停用对象不能作为完成条件');
      if (!a.preset && t.kind === 'place' && t.drop && hitConflict(t, { rect: t.drop }))
        fail('drop', '物件与落区不能重叠');
      if (t.hit && !['inspect', 'step', 'mark'].includes(t.kind)) fail('hit', '仅画面命中对象支持圈选');
      if (!a.preset && t.kind !== 'display' && !t.disabled) {
        for (const other of a.targets.slice(0, i)) {
          if (
            other.kind === 'display' ||
            other.disabled ||
            (t.when &&
              other.when &&
              t.when.field === other.when.field &&
              t.when.equals !== other.when.equals)
          )
            continue;
          if (zones(t).some((x) => zones(other).some((y) => hitConflict(x, y))))
            fail('rect', t.name + ' 与 ' + other.name + ' 操作范围重叠，请调整轮廓');
        }
      }
      if (t.requiredCount !== undefined && (t.kind !== 'place' || t.requiredCount > (t.max ?? 0)))
        fail('requiredCount', '需要放置的次数不能大于放置上限');
      if (t.detail !== undefined && !['inspect', 'step'].includes(t.kind))
        fail('detail', '只有点击区域或顺序对象可以展示详情');
      if (t.when && !validGuard(t.when)) fail('when', '条件类型或值与目标不匹配');
      if (t.source && t.kind !== 'display') fail('source', '只有回显对象可读取外部字段');
      if (
        t.accept &&
        t.kind === 'place' &&
        !t.accept.some((v) => Number.isInteger(+v) && +v >= (t.requiredCount ?? 1) && +v <= (t.max ?? 0))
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
    const routes = [...a.exits, a.cancel, a.escape].filter(Boolean);
    if (routes.length > 35) issue(['exits'], '含取消和退出在内最多 35 个出口');
    if (new Set(routes.map((r) => r?.id)).size !== routes.length) issue(['exits'], '出口 ID 重复');
    a.exits.forEach((r, i) => {
      if (r.when && !validGuard(r.when)) issue(['exits', i, 'when'], '条件目标不存在');
      if (Boolean(r.when) === (i === a.exits.length - 1))
        issue(['exits', i], '仅最后一个出口为无条件兜底');
    });
  });
export const activitySchema = z.union([activityV1Schema, componentActivitySchema, temporalSchema]);
// Keep import-only fields out of discovery as well as validation. The second
// stage runs the exact same geometry and completion checks used by the player.
function withoutPreset<T extends z.ZodRawShape>({preset: _preset, ...fields}: T) {
  return z.strictObject(fields);
}
export const authorActivitySchema = z.union([
  withoutPreset(activityV1Schema.shape), componentActivitySchema, withoutPreset(temporalSchema.shape),
]).pipe(activitySchema);
export type ActivityV1 = z.infer<typeof activityV1Schema>;
export type Activity = z.infer<typeof activitySchema>;
export type ActivityTarget = ActivityV1['targets'][number];
// Keep historical, structurally valid projects readable even when a route needs repair.
export function activityExitIssues(a: Activity): string[] {
  if (a.version !== 1 || a.preset) return [];
  const errors: string[] = [];
  const actions = a.targets.filter(t => !t.disabled && t.kind !== 'display');
  if (a.minimumMode || a.minimum !== actions.length) {
    for (const source of actions) {
      if (source.kind !== 'select') continue;
      for (const option of source.options ?? []) {
        if (source.accept && !source.accept.includes(option.id)) continue;
        const possible = actions.filter(t => t.when?.field !== source.id || t.when.equals === option.id);
        if (possible.length < (a.minimum ?? 0)) errors.push('选择「'+option.label+'」后最多完成 '+possible.length+' 处，请降低指定数量或改为全部完成');
      }
    }
  }
  for (const route of a.exits) {
    if (!route.when) continue;
    const { field, equals } = route.when;
    const target = a.targets.find((t) => t.id === field);
    if (!target) continue;
    const issue = (message: string) => errors.push('「' + route.name + '」' + message);
    if (target.disabled) issue('请启用分流对象或移除该出口');
    if (
      target.accept &&
      !target.accept.some((v) =>
        typeof equals === 'number' ? Number(v) === equals : v === String(equals).trim(),
      )
    )
      issue('分流条件不在允许提交的值中，请取消提交限制或调整出口条件');
    if (target.kind === 'place' && Number(equals) < (target.requiredCount ?? 1))
      issue('分流次数小于需要放置的次数，请调整出口条件');
    if (
      target.kind === 'text' &&
      (!String(equals).trim() || target.forbidden?.includes(String(equals).trim()))
    )
      issue('该文字禁止提交，请调整出口条件');
  }
  return errors;
}
export const activityRoutes = (a: Activity): ActivityV1['exits'] => [
  ...a.exits,
  ...(a.version === 2 && a.timeout ? [a.timeout] : []),
  ...('cancel' in a && a.cancel ? [a.cancel] : []),
  ...(a.escape ? [a.escape] : []),
];
export const activityAssets = (a: Activity) =>
  a.version === 2
    ? a.kind === 'component'
      ? Object.entries(a.resources).map(([k, r]) => ({
          id: r.assetId,
          type: a.manifest.resources[k].type,
        }))
      : a.targets.flatMap(t=>[...(t.assetId?[{id:t.assetId,type:'audio'}]:[]),...(t.backgroundImageAssetId?[{id:t.backgroundImageAssetId,type:'image'}]:[])])
    : a.targets.flatMap((t) => [
        ...(t.backgroundImageAssetId?[{id:t.backgroundImageAssetId,type:'image'}]:[]),
        ...(t.options??[]).flatMap(o=>o.backgroundImageAssetId?[{id:o.backgroundImageAssetId,type:'image'}]:[]),
        ...(t.assetId ? [{ id: t.assetId, type: t.media ?? 'image' }] : []),
        ...(t.options ?? []).flatMap((o) => (o.assetId ? [{ id: o.assetId, type: 'image' }] : [])),
        ...(t.options ?? []).flatMap((o) =>
          o.transition ? [{ id: o.transition.assetId, type: 'video' }] : [],
        ),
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

export function nativeOutput(t:ActivityTarget) {
  switch(t.kind){
    case 'select': case 'level': case 'color':
      return {type:'enum' as const,values:(t.options??[]).filter(o=>!o.disabled).map(o=>o.id)};
    case 'step': case 'inspect':return {type:'boolean' as const};
    case 'text':return {type:'text' as const,maxLength:t.maxLength??120};
    case 'number':return {type:'number' as const,min:t.min??-1e9,max:t.max??1e9};
    case 'place':return {type:'number' as const,min:0,max:t.max??1};
  }
}

export function activityReferences(nodes: import('../app/_types').AppNode[], visibleOnly = false) {
  const issues: { code: string; message: string; nodeId: string; clipId: string; severity: 'error' }[] =
    [];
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
    if (a.version === 2) {
      if (a.kind === 'component') {
        if (a.reviewOf) {
          const source = records.get(a.reviewOf)?.a;
          if (
            source?.version !== 2 ||
            source.kind !== 'component' ||
            source.digest !== a.digest ||
            source.reviewOf
          )
            report(nodeId, clipId, '回看包或版本不匹配 ' + a.reviewOf);
          visit(a.reviewOf, stack);
        }
        for (const [name, ref] of Object.entries(a.inputs)) {
          const from = records.get(ref.record)?.a;
          const input = a.manifest.inputs?.[name];
          const t = from?.version === 1 ? from.targets.find(x=>x.id===ref.field && !x.disabled) : undefined;
          const output = from?.version===2 && from.kind==='component' && !from.reviewOf
            ? from.manifest.outputs[ref.field]
            : t && nativeOutput(t);
          if (!output) report(nodeId, clipId, '输入引用失效 ' + name);
          else {
            if (
              !input ||
              output.type !== input.type ||
              (input.type === 'text' && output.type === 'text' && output.maxLength > input.maxLength) ||
              (input.type === 'enum' &&
                output.type === 'enum' &&
                output.values.some((v) => !input.values.includes(v))) ||
              (input.type === 'number' &&
                output.type === 'number' &&
                (output.min < input.min || output.max > input.max))
            )
              report(nodeId, clipId, '输入类型或范围不匹配 ' + name);
          }
          visit(ref.record, stack);
        }
      }
      stack.delete(id);
      visited.add(id);
      return;
    }
    const original = a.compareTo && records.get(a.compareTo)?.a;
    if (a.compareTo) {
      if (
        !original ||
        original.version !== 1 ||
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
        const src = records.get(source.record)?.a;
        if (
          !(src?.version===1 && src.targets.some(x=>x.id===source.field&&x.kind!=='display')) &&
          !(src?.version===2 && src.kind==='component' && !src.reviewOf && Object.hasOwn(src.manifest.outputs,source.field))
        )
          report(nodeId, clipId, t.name + ' 引用失效 ' + source.record + '/' + source.field);
        visit(source.record, stack);
      }
    stack.delete(id);
    visited.add(id);
  }
  for (const k of records.keys()) visit(k, new Set());
  return issues;
}
