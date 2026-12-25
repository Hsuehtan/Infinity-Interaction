import { z } from 'zod';
import { localAssetId } from './local-asset';
import { achievementEffectsSchema } from './achievements';

export const componentLimits = {
  files: 64,
  bytes: 5 * 1024 * 1024,
  message: 32768,
  review: 16384,
  rate: 60,
  exits: 12,
  slots: 32,
};
const key = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,100}$/)
  .refine((k) => !(k in Object.prototype) && k !== 'prototype');
const file = z
  .string()
  .max(160)
  .regex(
    /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(js|css|html|svg|json|png|jpg|jpeg|gif|webp|woff|woff2|ttf|otf|wav|mp3)$/,
  );
const label = z.string().trim().min(1).max(120);
const unique = (v: string[]) => new Set(v).size === v.length;
const slots = <T extends z.ZodType>(s: T) =>
  z.record(key, s).refine((v) => Object.keys(v).length <= componentLimits.slots, 'SLOT_LIMIT');
const numeric = { min: z.number(), max: z.number() };
const output = z
  .discriminatedUnion('type', [
    z.strictObject({ type: z.literal('enum'), values: z.array(key).min(1).max(32).refine(unique) }),
    z.strictObject({ type: z.literal('number'), ...numeric }),
    z.strictObject({ type: z.literal('boolean') }),
    z.strictObject({ type: z.literal('text'), maxLength: z.number().int().positive().max(120) }),
  ])
  .refine((o) => o.type !== 'number' || o.min <= o.max, 'OUTPUT_RANGE');
const param = z
  .discriminatedUnion('type', [
    z.strictObject({
      type: z.enum(['integer', 'number']),
      ...numeric,
      default: z.number(),
      label: label.optional(),
    }),
    z.strictObject({ type: z.literal('label'), default: z.string().max(500), label: label.optional() }),
  ])
  .refine(
    (p) =>
      p.type === 'label' ||
      (p.default >= p.min && p.default <= p.max && (p.type !== 'integer' || Number.isSafeInteger(p.default))),
    'PARAM_DEFAULT',
  );
export const componentManifestSchema = z
  .strictObject({
    packageKey: key,
    packageVersion: z.string().regex(/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/),
    sdkMajor: z.union([z.literal(1), z.literal(2)]),
    entry: file,
    capabilities: z
      .array(z.enum(['media.time', 'layout', 'media.pause', 'media.resume', 'media.seek']))
      .max(5)
      .refine(unique)
      .optional(),
    presentation: z.enum(['overlay', 'region', 'fullscreen']).optional(),
    exits: z.array(key).min(1).max(12).refine(unique).optional(),
    bindings: z.record(z.string().regex(/^#[A-Za-z_][A-Za-z0-9_-]{0,99}$/), key).optional(),
    modules: z.array(file.regex(/\.js$/)).max(63).optional(),
    html: file.regex(/\.html$/).optional(),
    css: file.regex(/\.css$/).optional(),
    svg: file.regex(/\.svg$/).optional(),
    modes: z
      .array(z.enum(['paused', 'playing']))
      .min(1)
      .max(2)
      .refine(unique),
    params: slots(param),
    resources: slots(
      z.strictObject({ type: z.enum(['image', 'audio']), required: z.boolean(), label: label.optional() }),
    ),
    outputs: slots(output),
    inputs: slots(output).optional(),
    review: z
      .strictObject({
        type: z.enum(['pointList', 'numberList']),
        maxItems: z.number().int().positive().max(1024),
      })
      .optional(),
    input: z
      .array(z.enum(['pointer', 'keyboard', 'step']))
      .length(3)
      .refine(unique),
  })
  .superRefine((m, ctx) => {
    const issue = (field: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [field], message });
    if (m.sdkMajor === 1) {
      if (!m.entry.endsWith('.js')) issue('entry', 'JS_ENTRY_REQUIRED');
      for (const f of ['capabilities', 'presentation', 'exits', 'bindings'] as const)
        if (m[f] !== undefined) issue(f, 'SDK2_REQUIRED');
      if ([...Object.values(m.outputs), ...Object.values(m.inputs ?? {})].some((o) => o.type === 'text'))
        issue('outputs', 'SDK2_REQUIRED');
      return;
    }
    if (m.entry !== 'index.html') issue('entry', '需要 index.html 入口');
    for (const f of ['html', 'css', 'svg', 'modules'] as const)
      if (m[f] !== undefined) issue(f, '请在入口网页直接引用本地文件');
    for (const f of ['capabilities', 'presentation', 'exits'] as const)
      if (!m[f]) issue(f, '缺少 SDK 2 声明 ' + f);
    if (m.exits?.some((k) => ['cancel', 'escape', 'timeout'].includes(k)))
      issue('exits', '请勿使用系统保留出口名');
    if (m.modes.includes('playing') && m.exits?.length === 12) issue('exits', '请为超时保留一个出口');
    const names = Object.values(m.bindings ?? {});
    if (names.length > 32 || names.some((id) => !m.exits?.includes(id)))
      issue('bindings', '绑定超限或目标出口未声明');
    if (names.length && Object.keys(m.outputs).length)
      issue('bindings', '有输出字段时请由页面调用 ii.submit');
  });
export type ComponentManifest = z.infer<typeof componentManifestSchema>;
export const byteSize = (s: string) => new TextEncoder().encode(s).length;
export function declaredFiles(m: ComponentManifest) {
  return [m.entry, ...(m.modules ?? []), m.html, m.css, m.svg].filter((s): s is string => !!s);
}
export const componentPackageSchema = z
  .strictObject({
    manifest: componentManifestSchema,
    files: z
      .array(z.strictObject({ path: file, content: z.string().min(1).max(componentLimits.bytes) }))
      .min(1)
      .max(componentLimits.files),
  })
  .superRefine(({ manifest: m, files }, ctx) => {
    const expected = new Set(declaredFiles(m));
    if (expected.size !== declaredFiles(m).length)
      ctx.addIssue({ code: 'custom', path: ['manifest'], message: 'DUPLICATE_PATH' });
    const seen = new Set<string>();
    let size = byteSize(JSON.stringify(m));
    files.forEach(({ path, content }, i) => {
      const problem = (message: string) =>
        ctx.addIssue({ code: 'custom', path: ['files', i, 'path'], message });
      if (seen.has(path.toLowerCase()) || path.toLowerCase() === 'manifest.json') problem('DUPLICATE_PATH');
      seen.add(path.toLowerCase());
      if (!expected.delete(path) && m.sdkMajor === 1) problem('UNDECLARED_FILE');
      if (/[\u0000]|\p{Cs}/u.test(content)) problem('INVALID_ENCODING');
      size += byteSize(content);
      if (size > componentLimits.bytes) problem('PACKAGE_LIMIT');
    });
    for (const path of expected)
      ctx.addIssue({ code: 'custom', path: ['files', path], message: 'MISSING_FILE' });
  });
export type ComponentPackage = z.infer<typeof componentPackageSchema>;
export const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
const primitive = z.union([z.string().max(120), z.boolean(), z.number()]);
const route = z.strictObject({
  id: key,
  name: label,
  resume: z.boolean().optional(),
  when: z.strictObject({ field: key, equals: primitive }).optional(),
});
export function accepts(o: z.infer<typeof output>, v: unknown) {
  return o.type === 'text'
    ? typeof v === 'string' && v.length <= o.maxLength
    : o.type === 'enum'
      ? typeof v === 'string' && o.values.includes(v)
      : o.type === 'boolean'
        ? typeof v === 'boolean'
        : typeof v === 'number' && Number.isFinite(v) && v >= o.min && v <= o.max;
}
export const componentActivitySchema = z
  .strictObject({
    version: z.literal(2),
    kind: z.literal('component'),
    layer: z.number().int().min(0).max(8).optional(),
    mode: z.enum(['paused', 'playing']),
    manifest: componentManifestSchema,
    digest: digestSchema,
    params: slots(z.union([z.string().max(500), z.number()])),
    resources: slots(z.strictObject({ assetId: localAssetId })),
    inputs: slots(z.strictObject({ record: key, field: key, empty: primitive })),
    reviewOf: key.optional(),
    record: key,
    exits: z.array(route).min(1).max(12),
    cancel: route.optional(),
    escape: route.optional(),
    timeout: route.optional(),
    effects: achievementEffectsSchema.optional(),
    effectExit: key.optional(),
    milestone: key.optional(),
    submitLabel: label.optional(),
  })
  .superRefine((a, ctx) => {
    const m = a.manifest;
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    if (!m.modes.includes(a.mode) || !!a.timeout !== (a.mode === 'playing'))
      issue(['mode'], 'UNSUPPORTED_MODE');
    if (a.effectExit && (a.reviewOf || !m.exits?.includes(a.effectExit)))
      issue(['effectExit'], '请指定有效的计分出口');
    if (a.reviewOf && (!m.review || a.reviewOf === a.record || a.effects?.length))
      issue(['reviewOf'], 'INVALID_REVIEW');
    for (const slot of ['params', 'resources', 'inputs'] as const)
      for (const k of Object.keys(a[slot]))
        if (!Object.hasOwn(m[slot] ?? {}, k)) issue([slot, k], 'UNDECLARED_SLOT');
    for (const [k, p] of Object.entries(m.params)) {
      const v = a.params[k];
      if (
        p.type === 'label'
          ? typeof v !== 'string'
          : typeof v !== 'number' ||
            v < p.min ||
            v > p.max ||
            (p.type === 'integer' && !Number.isSafeInteger(v))
      )
        issue(['params', k], 'PARAM_RANGE');
    }
    for (const [k, p] of Object.entries(m.inputs ?? {}))
      if (a.inputs[k] && !accepts(p, a.inputs[k].empty)) issue(['inputs', k], 'INVALID_INPUT');
    const routes = [...a.exits, ...[a.cancel, a.escape, a.timeout].filter((r) => !!r)];
    // Read-only playback may have its own single continue route, independent of the original decision.
    const singleReview=!!a.reviewOf && a.exits.length===1;
    if (m.sdkMajor === 2 && !singleReview && a.exits.length !== m.exits?.length) issue(['exits'], '请配置所有具名结果');
    if (routes.length > 12) issue(['exits'], 'EXIT_LIMIT');
    const ids = new Set<string>();
    routes.forEach((r, i) => {
      const path =
        i < a.exits.length
          ? ['exits', i]
          : [r === a.cancel ? 'cancel' : r === a.escape ? 'escape' : 'timeout'];
      if (ids.has(r.id)) issue([...path, 'id'], 'DUPLICATE_ID');
      ids.add(r.id);
      if (m.sdkMajor === 2) {
        if (r.when) issue([...path, 'when'], 'SDK 2 请直接按具名结果跳转');
        if (!singleReview && i < a.exits.length && !m.exits?.includes(r.id)) issue([...path, 'id'], '出口不在玩法包声明中');
      } else if (!!r.when !== i < a.exits.length - 1) issue([...path, 'when'], 'EXIT_FALLBACK');
      if (r.when && (!m.outputs[r.when.field] || !accepts(m.outputs[r.when.field], r.when.equals)))
        issue([...path, 'when'], 'INVALID_CONDITION');
    });
  });
export type ComponentActivity = z.infer<typeof componentActivitySchema>;
export function missingResources(a: ComponentActivity) {
  return Object.keys(a.manifest.resources).filter((k) => a.manifest.resources[k].required && !a.resources[k]);
}
export function componentInstance(
  manifest: ComponentManifest,
  digest: string,
  record: string,
): ComponentActivity {
  return {
    version: 2,
    kind: 'component',
    mode: manifest.modes[0],
    ...(manifest.modes[0] === 'playing' ? { timeout: { id: 'timeout', name: '超时', resume: true } } : {}),
    manifest,
    digest,
    record,
    params: Object.fromEntries(Object.entries(manifest.params).map(([k, v]) => [k, v.default])),
    inputs: {},
    resources: {},
    exits: manifest.exits?.map((id) => ({ id, name: id, resume: true })) ?? [
      { id: 'done', name: '继续', resume: true },
    ],
  };
}
