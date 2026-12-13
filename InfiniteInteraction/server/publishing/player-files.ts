import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { getMedia, putMediaOnce } from '../storage';
import { requireCondition } from '../errors';

export const playerNames = ['player.js', 'player.css'] as const;
export type PlayerFiles = Record<(typeof playerNames)[number], string>;
const sha = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const key = (digest: string) => 'published/runtime/v4/' + digest;

export async function playerBytes(digest: string) {
  requireCondition(/^[a-f0-9]{64}$/.test(digest), 409, 'PLAYER_HASH', '播放器摘要无效');
  const res = await getMedia(key(digest));
  requireCondition(
    res.Body && res.ContentLength && res.ContentLength <= 8000000,
    409,
    'PLAYER_MISSING',
    '播放器文件不可用',
  );
  const bytes = await res.Body.transformToByteArray();
  requireCondition(sha(bytes) === digest, 409, 'PLAYER_HASH', '固定播放器校验失败');
  return bytes;
}

export async function pinPlayer() {
  const pinned = {} as PlayerFiles;
  for (const name of playerNames) {
    const path = 'build/playback-v4/' + name;
    const bytes = await readFile(path);
    const digest = sha(bytes);
    try {
      await putMediaOnce(key(digest), path, bytes.length);
    } catch (error) {
      if ((error as { $metadata?: { httpStatusCode: number } }).$metadata?.httpStatusCode !== 412)
        throw error;
    }
    await playerBytes(digest);
    pinned[name] = digest;
  }
  return pinned;
}
