import { z } from 'zod';
import type { RuntimeProgram } from '@/app/_utils/graphRuntime';
import type { CheckpointPolicy } from '@/shared/checkpoint-policy';
import { maxCheckpointBytes, validateCheckpoint, type Checkpoint } from '@/shared/checkpoints';

export type PlayerPartition = {
  environment: 'preview' | 'offline';
  workId: string;
  versionId: string;
  player: string;
};
export type SaveContext = { scope: PlayerPartition; program: RuntimeProgram; policy: CheckpointPolicy };
const itemSchema = z
  .object({
    format: z.literal(1),
    scope: z.string(),
    digest: z.string(),
    sequence: z.number().int().positive(),
    runId: z.uuid(),
    savedAt: z.number().int().positive(),
    point: z.unknown(),
  })
  .strict();
type Item = Omit<z.infer<typeof itemSchema>, 'point'> & { point: Checkpoint };
type Sealed = { bytes: string; checksum: string };
type Row = { generation: string; sequence: number; current?: Sealed; backup?: Sealed };
export type Slot = {
  key: string;
  digest: string;
  generation: string;
  sequence: number;
  item?: Item;
  backup?: Sealed;
  problem?: 'backup' | 'corrupt' | 'unsupported';
};

const failure = '浏览器无法使用本机存储，请仅本次游玩。';
const conflict = '进度已在其他标签页改变或清除。请退出并重新读入，或仅本次游玩。';
const unsupported = '此进度格式尚未支持，请使用兼容版本。';
const tooLarge = '进度超过 256 KiB，已保留原存档。';
export function saveMessage(error: unknown) {
  if (error instanceof DOMException && error.name === 'QuotaExceededError')
    return '本机存储空间不足，已保留上一次进度。';
  if (
    error instanceof Error &&
    !(error instanceof DOMException) &&
    [conflict, tooLarge, failure, unsupported].includes(error.message)
  )
    return error.message;
  return failure;
}

// Local progress belongs to one browser identity, work, revision, and channel.
// The launcher partitions by its HttpOnly cookie and atomically compares both
// fields before replacing the current and backup copies, even across ports.
async function transact(key: string, previous?:Slot, row?:Row): Promise<Row | undefined> {
  const expected = previous && {generation: previous.generation, sequence:previous.sequence};
  const response = await fetch('./progress', {
    method:'POST', credentials:'same-origin', redirect:'error', cache:'no-store',
    headers:{'X-II':'1','Content-Type':'application/json'},
    body:JSON.stringify({key,expected,row}), signal:AbortSignal.timeout(5000)
  });
  if (response.status===409) throw new Error(conflict);
  if (response.status===413) throw new Error(tooLarge);
  if (!response.ok) throw new Error(failure);
  return (await response.json()).row ?? undefined;
}

async function sha(bytes: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(bytes));
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}
function size(bytes: string) {
  if (bytes.length > maxCheckpointBytes || new TextEncoder().encode(bytes).byteLength > maxCheckpointBytes)
    throw new Error(tooLarge);
}
export async function readSlot(context: SaveContext): Promise<Slot> {
  const { scope, program, policy } = context;
  if (!scope.player || !scope.workId || !scope.versionId || !policy.enabled) throw new Error(failure);
  const key = await sha(
    JSON.stringify([scope.environment, scope.player, scope.workId, scope.versionId]),
  );
  // versionId is the immutable project + media + package digest. Resolved media
  // paths contain transient port/session data so they cannot identify a save.
  const digest = await sha(JSON.stringify([key, policy]));
  const row = await transact(key);
  if (!row) return { key, digest, generation: '', sequence: 0 };
  const base = { key, digest, generation: row.generation, sequence: row.sequence };
  if (!Number.isSafeInteger(row.sequence) || row.sequence < 0 || !z.uuid().safeParse(row.generation).success)
    return { ...base, problem: 'corrupt' };
  if (row.sequence === 0 && !row.current && !row.backup) return base;
  for (const candidate of [row.current, row.backup]) {
    if (!candidate) continue;
    try {
      if (typeof candidate.bytes !== 'string') continue;
      size(candidate.bytes);
      if ((await sha(candidate.bytes)) !== candidate.checksum) continue;
      const raw = JSON.parse(candidate.bytes);
      if (raw?.format !== 1 || raw.point?.format !== 1) return { ...base, problem: 'unsupported' };
      const item = itemSchema.parse(raw);
      const backup = candidate === row.backup;
      if (
        item.scope !== key ||
        item.digest !== digest ||
        item.runId !== row.generation ||
        item.sequence > row.sequence ||
        (!backup && item.sequence !== row.sequence)
      )
        continue;
      const point = validateCheckpoint(program, policy, item.point);
      return {
        ...base,
        item: { ...item, point },
        backup: candidate,
        ...(backup ? { problem: 'backup' as const } : {}),
      };
    } catch {
      /* Try the previous committed copy. */
    }
  }
  return { ...base, problem: 'corrupt' };
}
export async function eraseSlot(previous: Slot): Promise<Slot> {
  const generation = crypto.randomUUID();
  await transact(previous.key, previous, { generation, sequence: 0 });
  return { key: previous.key, digest: previous.digest, generation, sequence: 0 };
}

export async function writeSlot(context: SaveContext, previous: Slot, point: Checkpoint): Promise<Slot> {
  if (previous.problem === 'unsupported' || previous.problem === 'corrupt') throw new Error(unsupported);
  const generation = previous.generation || crypto.randomUUID();
  const sequence = previous.sequence + 1;
  const item: Item = {
    format: 1,
    scope: previous.key,
    digest: previous.digest,
    runId: generation,
    sequence,
    savedAt: Date.now(),
    point: validateCheckpoint(context.program, context.policy, point),
  };
  const bytes = JSON.stringify(item);
  size(bytes);
  const current = { bytes, checksum: await sha(bytes) };
  await transact(previous.key, previous, { generation, sequence, current, ...(previous.backup && { backup: previous.backup }) });
  return { key: previous.key, digest: previous.digest, generation, sequence, item, backup: current };
}
