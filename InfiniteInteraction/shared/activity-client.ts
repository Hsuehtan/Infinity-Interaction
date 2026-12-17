import { z } from 'zod';
import type { ActivityV1 as Activity } from './activity';

// Read only the fields used for negotiation. Older accounts may omit activities.
const capabilities = z.object({
  activities: z.object({
    version: z.number().int(),
    primitives:z.object({version:z.literal(2),targets:z.array(z.string())}),
    actions: z.array(z.string()),
  }),
});

export async function withActivitySupport<T>(
  readAccount: () => Promise<{ capabilities?: unknown }>,
  target: string,
  requiredActions: readonly string[],
  proceed: () => Promise<T>,
) {
  const result = capabilities.safeParse((await readAccount()).capabilities);
  const supported = result.success ? result.data.activities : undefined;
  const missing = requiredActions.filter((action) => !supported?.actions.includes(action));
  if (supported?.version !== 1 || !supported.primitives.targets.includes(target) || missing.length) {
    return {
      ok: false as const,
      code: 'ACTIVITY_UNSUPPORTED',
      target,
      missing,
      message: '服务缺少互动目标或动作，已保留原工程。请更新服务或另建降级副本。',
    };
  }
  return { ok: true as const, result: await proceed() };
}

export async function withAdvancedSupport<T>(
  read: () => Promise<{ capabilities?: unknown }>,
  needs: {
    mode?: 'native/playing' | 'native/paused' | 'component/playing' | 'component/paused';
    actions?: string[];
    shapes?: string[];
    states?: string[];
    maxPoints?: number;
    localSave?: boolean;
  },
  proceed: () => Promise<T>,
) {
  const parsed = z
    .object({
      advanced: z.object({
        temporal: z
          .object({
            version: z.literal(2),
            modes: z.array(z.string()),
            actions: z.array(z.string()),
            shapes: z.array(z.string()).optional(),
            states: z.array(z.string()).optional(),
            maxPoints: z.number().optional(),
          })
          .optional(),
        components: z.object({ sdkMajor: z.literal(1), modes: z.array(z.string()) }).optional(),
        checkpoints: z.object({ version: z.literal(1), storage: z.literal('local') }).optional(),
      }),
    })
    .safeParse((await read()).capabilities);
  const advanced = parsed.data?.advanced;
  const missing = (needs.actions ?? []).filter((a) => !advanced?.temporal?.actions.includes(a));
  if (
    needs.mode &&
    !(needs.mode.startsWith('native/') ? advanced?.temporal : advanced?.components)?.modes.includes(
      needs.mode,
    )
  )
    missing.push(needs.mode);
  for (const key of ['shapes', 'states'] as const)
    for (const field of needs[key] ?? [])
      if (!advanced?.temporal?.[key]?.includes(field)) missing.push(field);
  if ((needs.maxPoints ?? 0) > (advanced?.temporal?.maxPoints ?? 0)) missing.push('maxPoints');
  if (needs.localSave && !advanced?.checkpoints) missing.push('checkpoints/v1');
  if (missing.length)
    return {
      ok: false as const,
      code: 'ACTIVITY_UNSUPPORTED',
      missing,
      message: '服务未启用所需能力，已保留原工程。',
    };
  return { ok: true as const, result: await proceed() };
}

// Negotiate geometry and presentation explicitly before sending a new composition.
// A legacy server supporting only rects must never receive a flattened polygon.
export async function withPrimitiveSupport<T>(
  read: () => Promise<{ capabilities?: unknown }>,
  activity: Activity,
  proceed: () => Promise<T>,
) {
  const schema = z.object({
    activities: z.object({
      version: z.literal(1),
      actions: z.array(z.string()),
      maxTargets: z.number(),
      maxOptions: z.number(),
      maxExits: z.number(),
      primitives: z.object({
        version: z.literal(2),
        targets: z.array(z.string()),
        shapes: z.array(z.string()),
        states: z.array(z.string()),
        completion: z.array(z.string()),
        maxPoints: z.number(),
      }),
    }),
  });
  const supported = schema.safeParse((await read()).capabilities).data?.activities;
  const p = supported?.primitives;
  const missing = new Set<string>();
  if (!supported || !p) missing.add('activities.primitives/v2');
  else {
    if (activity.targets.length > supported.maxTargets) missing.add('maxTargets');
    if (activity.exits.length > supported.maxExits) missing.add('maxExits');
    const completion =
      activity.completion ??
      (activity.targets.every((t) => ['inspect', 'step'].includes(t.kind)) ? 'auto' : 'submit');
    if (!p.completion.includes(completion)) missing.add(completion);
    if (completion === 'submit' && !supported.actions.includes('submit')) missing.add('submit');
    for (const state of Object.keys(activity.submitStyle ?? {}))
      if (!p.states.includes(state)) missing.add(state);
    for (const t of activity.targets) {
      if (!p.targets.includes(t.kind)) missing.add(t.kind);
      if ((t.options?.length ?? 0) > supported.maxOptions) missing.add('maxOptions');
      for (const zone of [t, ...(t.options ?? [])]) {
        if (!zone.rect) continue;
        const shape = zone.hit?.type ?? 'rect';
        if (!p.shapes.includes(shape)) missing.add(shape);
        if (zone.hit?.type === 'polygon' && zone.hit.points.length > p.maxPoints)
          missing.add('maxPoints');
      }
      for (const state of Object.keys(t.style ?? {})) if (!p.states.includes(state)) missing.add(state);
      const actions: Record<string, string[]> = {
        inspect: ['open', 'close'],
        step: ['order'],
        mark: ['mark'],
        place: ['place'],
        display: [],
      };
      for (const action of actions[t.kind] ?? ['set'])
        if (!supported.actions.includes(action)) missing.add(action);
    }
  }
  if (missing.size)
    return {
      ok: false as const,
      code: 'ACTIVITY_UNSUPPORTED',
      missing: [...missing],
      message: '服务缺少所需的画面互动能力，原工程已保留。',
    };
  return { ok: true as const, result: await proceed() };
}
