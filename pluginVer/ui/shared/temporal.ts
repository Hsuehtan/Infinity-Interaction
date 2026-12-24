import { hitSchema, targetStyleSchema } from './interaction-appearance';
import { hitConflict } from './hit.mjs';
import { z } from 'zod';
import { localAssetId } from './local-asset';
import { achievementEffectsSchema } from './achievements';
import { targetRect } from './temporalRuntime.mjs';

const key = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,100}$/)
  .refine((id) => !(id in Object.prototype));
const label = z.string().trim().min(1).max(120);
const sec = z
  .number()
  .min(0)
  .max(86400)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-7, '时间精度为 0.01 秒');
const rect = z
  .object({
    x: z.number().min(0),
    y: z.number().min(0),
    width: z.number().positive(),
    height: z.number().positive(),
  })
  .strict()
  .refine((r) => r.x + r.width <= 1.00000001 && r.y + r.height <= 1.00000001, '热区越出画面');
const route = z.object({ id: key, name: label, resume: z.boolean().optional() }).strict();
const ids = z.array(key).min(1).max(32);
export const interactionKeyframes = z.array(z.object({
  id:z.string().max(256),property:z.enum(['x','y','width','height','opacity','rotation','volume']),
  time:z.number(),value:z.number(),interpolation:z.enum(['linear','hold']).optional(),
}).strict()).max(4096);
const target = z
  .object({
    kind: z.literal('inspect'),
    effects: achievementEffectsSchema.optional(),
    authorAlias: z.string().max(120).optional(),
    keyframes: interactionKeyframes.optional(),
    backgroundImageAssetId: localAssetId.optional(),
    clickCount:z.number().int().min(1).max(20).optional(),
    key:z.string().min(1).max(64).optional(),
    keyLabel:z.string().max(64).optional(),
    showCueLabel:z.boolean().optional(),
    showCountdown:z.boolean().optional(),
    detail: z.literal(false).optional(),
    hit: hitSchema.optional(),
    style: targetStyleSchema.optional(),
    label: z.string().max(120).optional(),
    errorHint: z.string().max(120).optional(),
    hint: z.string().max(120).optional(),
    disabled: z.boolean().optional(),
    id: key,
    name: label,
    feedback: z.string().max(500),
    rect,
    window: z.tuple([sec, sec]).optional(),
    action: z.enum(['tap', 'hold']),
    holdSec: sec.optional(),
    trigger: z.enum(['threshold', 'release']).optional(),
    releaseBeforeSec: sec.optional(),
    priority: z.number().int().min(0).max(999).optional(),
    frames: z
      .array(z.object({ time: sec, rect }).strict())
      .min(1)
      .max(64)
      .optional(),
    progress: z.enum(['bar', 'ring']).optional(),
    assetId: localAssetId.optional(),
    media: z.literal('audio').optional(),
  })
  .strict();
export const temporalSchema = z
  .object({
    version: z.literal(2),
    kind: z.literal('native'),
    mode: z.enum(['playing', 'paused']),
    record: key,
    submitStyle: targetStyleSchema.optional(),
    submitLabel: label.optional(),
    preset: z.literal('inspect').optional(),
    targets: z.array(target).min(1).max(32),
    completion: z.union([
      z.object({ any: z.literal(true) }).strict(),
      z.object({ allOf: ids }).strict(),
      z.object({ count: z.number().int().min(1).max(32) }).strict(),
      z.object({ sequence: ids }).strict(),
    ]),
    exits: z
      .array(
        route
          .extend({
            when: z
              .object({ field: key, equals: z.literal(true) })
              .strict()
              .optional(),
          })
          .strict(),
      )
      .min(1)
      .max(33),
    timeout: route,
    escape: z.object({ id: key, name: label }).strict().optional(),
    effects: achievementEffectsSchema.optional(),
    milestone: key.optional(),
  })
  .strict()
  .superRefine((a, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    const fields = new Set(a.targets.map((t) => t.id));
    if (fields.size !== a.targets.length) issue(['targets'], '目标 ID 重复');
    const routes = [...a.exits, a.timeout, ...(a.escape ? [a.escape] : [])];
    if (routes.length > 35 || new Set(routes.map((r) => r.id)).size !== routes.length)
      issue(['exits'], '出口重复或总数超过 35');
    a.exits.forEach((r, i) => {
      if (r.when && !fields.has(r.when.field)) issue(['exits', i], '条件目标不存在');
      if (!!r.when === (i === a.exits.length - 1)) issue(['exits', i], '仅最后一个成功出口为兜底');
    });
    a.targets.forEach((t, i) => {
      if (!!t.assetId !== !!t.media) issue(['targets', i], '局部反馈需要音频素材');
      if (
        t.action === 'tap' &&
        (t.holdSec !== undefined || t.trigger || t.releaseBeforeSec !== undefined)
      )
        issue(['targets', i], '点按不支持长按设置');
      if (
        t.action === 'hold' &&
        (!t.holdSec ||
          !t.trigger ||
          (t.trigger === 'release'
            ? !(t.releaseBeforeSec! > t.holdSec)
            : t.releaseBeforeSec !== undefined))
      )
        issue(['targets', i], '长按需正阈值，松开上界必须大于阈值');
      if (t.frames?.some((f, j, fs) => j > 0 && f.time <= fs[j - 1].time))
        issue(['targets', i, 'frames'], '关键帧需按时间递增');
    });
    for (const t of a.targets) if (t.disabled) fields.delete(t.id);
    if (!fields.size) issue(['targets'], '至少启用一个目标');
    const c = a.completion;
    const names = 'sequence' in c ? c.sequence : 'allOf' in c ? c.allOf : [];
    if (
      names.some((k) => !fields.has(k)) ||
      new Set(names).size !== names.length ||
      ('count' in c && c.count > fields.size)
    )
      issue(['completion'], '完成条件重复、缺少目标或数量不可达');
  });
export type TemporalActivity = z.infer<typeof temporalSchema>;
export type TemporalTarget = TemporalActivity['targets'][number];
export const temporalActions = [
  'down',
  'move',
  'up',
  'cancel',
  'tap',
  'alternative',
  'interrupt',
  'buffer',
  'resume',
  'tick',
  'exit',
] as const;
export const temporalCapabilities = {
  version: 2,
  modes: ['native/playing', 'native/paused'],
  actions: temporalActions,
  window: '[start,end)',
  clock: 'scene-seconds',
  targetTime: 'clip-relative-seconds',
  maxTargets: 32,
  maxFrames: 64,
  shapes: ['rect', 'ellipse', 'polygon'],
  maxPoints: 64,
  states: ['normal', 'hover', 'pressed', 'done', 'focus', 'disabled'],
  step: 0.01,
} as const;
export type TemporalGesture = {
  action: (typeof temporalActions)[number];
  targetId?: string;
  pointer?: string;
  x?: number;
  y?: number;
  repeat?: boolean;
  key?: string;
};
export type TemporalEvent = TemporalGesture & {
  type: 'temporal.input';
  nodeId: string;
  clipId: string;
  visit: number;
  attempt: number;
  eventId: string;
  time: number;
  inputs?: TemporalGesture[];
};
export type TemporalState = {
  us: number;
  mode: TemporalActivity['mode'];
  buffering: boolean;
  holds: { pointer: string; id: string; start: number; x?: number; y?: number }[];
  lastId?: string;
  serial: number;
  clicks?:Record<string,number>;
  feedbackId?: string;
};

export function defaultTemporal(record: string, duration: number): TemporalActivity {
  return {
    version: 2,
    kind: 'native',
    preset: 'inspect',
    mode: 'playing',
    record,
    targets: [
      {
        kind: 'inspect',
        id: 'hold',
        name: '按住接通',
        action: 'hold',
        holdSec: Math.min(0.8, Math.max(0.01, Math.floor(duration * 50) / 100)),
        trigger: 'threshold',
        feedback: '已接通',
        rect: { x: 0.4, y: 0.35, width: 0.2, height: 0.24 },
      },
    ],
    completion: { any: true },
    exits: [{ id: 'done', name: '接通', resume: true }],
    timeout: { id: 'timeout', name: '未接通', resume: true },
  };
}

// The four overlap inequalities are affine between consecutive keyframes.
function overlap(a: TemporalTarget, b: TemporalTarget, from: number, to: number) {
  if (!a.frames?.length && !b.frames?.length) return hitConflict(a, b);
  const edges = (t: number) => {
    const r = targetRect(a, t),
      s = targetRect(b, t);
    return [r.x + r.width - s.x, s.x + s.width - r.x, r.y + r.height - s.y, s.y + s.height - r.y];
  };
  const lo = edges(from),
    hi = edges(to);
  let start = 0,
    end = 1;
  for (let i = 0; i < 4; i++) {
    const x = lo[i] - 1e-9,
      y = hi[i] - 1e-9;
    if (x <= 0 && y <= 0) return false;
    if (x <= 0) start = Math.max(start, -x / (y - x));
    if (y <= 0) end = Math.min(end, x / (x - y));
  }
  return start < end;
}
function blocked(above: TemporalTarget, below: TemporalTarget, points: number[]) {
  if (above.hit && above.hit.type !== 'rect' && JSON.stringify(above.hit) !== JSON.stringify(below.hit))
    return false;
  return points.every((t) => {
    const r = targetRect(above, t),
      s = targetRect(below, t);
    return (
      r.x <= s.x && r.y <= s.y && r.x + r.width >= s.x + s.width && r.y + r.height >= s.y + s.height
    );
  });
}

export function temporalDiagnostics(a: TemporalActivity, duration: number, start = 0) {
  const errors: string[] = [];
  const c = a.completion,
    required = 'sequence' in c ? c.sequence : 'allOf' in c ? c.allOf : [];
  const jobs = a.targets
    .filter((t) => !t.disabled)
    .map((t) => {
      const [from, to] = t.window ?? [0, duration];
      const seconds = t.holdSec ?? 0;
      const at = t.name + '（' + (start + from).toFixed(2) + '–' + (start + to).toFixed(2) + ' 秒）';
      if (to <= from || to > duration + 1e-8) errors.push(at + ' 子窗为空或越界');
      if (to - from <= seconds + 1e-8) errors.push(at + ' 窗口不足，达标必须早于结束');
      if (t.frames?.some((f) => f.time > duration + 1e-8)) errors.push(at + ' 关键帧超出片段');
      return { t, at, from, to, seconds };
    });
  for (const [i, x] of jobs.entries())
    for (const y of jobs.slice(i + 1)) {
      const from = Math.max(x.from, y.from),
        to = Math.min(x.to, y.to);
      if (from >= to) continue;
      const points = [
        from,
        ...[...(x.t.frames ?? []), ...(y.t.frames ?? [])]
          .map((f) => f.time)
          .filter((t) => t > from && t < to)
          .sort((a, b) => a - b),
        to,
      ];
      if (!points.slice(1).some((v, j) => overlap(x.t, y.t, points[j], v))) continue;
      if (x.t.priority === undefined || y.t.priority === undefined || x.t.priority === y.t.priority)
        errors.push(x.at + ' 与 ' + y.at + ' 重叠，请指定不同优先级');
      else {
        const [hi, lo] = x.t.priority > y.t.priority ? [x, y] : [y, x];
        if (from === lo.from && to === lo.to && blocked(hi.t, lo.t, points))
          errors.push(lo.at + ' 完全被 ' + hi.t.name + ' 遮挡');
      }
    }
  const jobsToRun = required.length ? required.map((k) => jobs.find((x) => x.t.id === k)!) : jobs;
  if (jobsToRun.some((j) => !j)) return [...errors, '完成条件对应的目标不可用'];
  const goal = 'count' in c ? c.count : required.length || 1;
  const sequence = 'sequence' in c;
  if (!sequence) jobsToRun.sort((x, y) => x.to - y.to || x.seconds - y.seconds);
  // Bound the search on untrusted projects. An undecided schedule requires manual simplification.
  let budget = 20000;
  const seen = new Map<number, number>();
  function possible(now: number, used: number, count: number): boolean {
    if (count >= goal) return true;
    if (--budget < 0 || (seen.get(used) ?? Infinity) <= now) return false;
    seen.set(used, now);
    if (
      jobsToRun.filter((j, i) => !(used & (1 << i)) && now + j.seconds < j.to - 1e-8).length <
      goal - count
    )
      return false;
    return jobsToRun.some((j, i) => {
      if ((sequence && i !== count) || used & (1 << i)) return false;
      const done = Math.max(now, j.from) + j.seconds;
      return done < j.to - 1e-8 && possible(done + 1e-6, used | (1 << i), count + 1);
    });
  }
  if (!possible(0, 0, 0))
    errors.push(
      (budget < 0 ? '请简化窗口以复核单指可完成性' : '单指无法依次完成') +
        ' · ' +
        jobsToRun.map((j) => j.at).join('、'),
    );
  return errors;
}
