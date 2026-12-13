import { z } from 'zod';
import type { ActivityV1 as Activity } from './activity';

// Read only the fields used for negotiation. Older accounts may omit activities.
const capabilities = z.object({
  activities: z.object({
    version: z.number().int(),
    presets: z.array(z.string()),
    actions: z.array(z.string()),
  }),
});

export async function withActivitySupport<T>(
  readAccount: () => Promise<{ capabilities?: unknown }>,
  preset: Activity['preset'],
  requiredActions: readonly string[],
  proceed: () => Promise<T>,
) {
  const result = capabilities.safeParse((await readAccount()).capabilities);
  const supported = result.success ? result.data.activities : undefined;
  const missing = requiredActions.filter((action) => !supported?.actions.includes(action));
  if (supported?.version !== 1 || !supported.presets.includes(preset) || missing.length) {
    return {
      ok: false as const,
      code: 'ACTIVITY_UNSUPPORTED',
      preset,
      missing,
      message: '服务缺少互动预设或动作，已保留原工程。请更新服务或另建降级副本。',
    };
  }
  return { ok: true as const, result: await proceed() };
}

export async function withAdvancedSupport<T>(
  read: () => Promise<{ capabilities?: unknown }>,
  needs: {
    mode?: 'native/playing' | 'native/paused' | 'component/playing' | 'component/paused';
    actions?: string[];
    localSave?: boolean;
  },
  proceed: () => Promise<T>,
) {
  const parsed = z
    .object({
      advanced: z.object({
        temporal: z
          .object({ version: z.literal(2), modes: z.array(z.string()), actions: z.array(z.string()) })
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
