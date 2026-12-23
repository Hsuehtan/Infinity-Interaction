import { gameplayIssues, lockedGameplay } from '../shared/gameplay';
import type { AppNode } from '../app/_types';
import { AppError } from './errors';
export function assertGameplay(nodes: AppNode[]) {
  const [first] = gameplayIssues(nodes);
  if (first) throw new AppError(409, first.code, first.message, { ...first });
}
export function requireCurrentPackages(nodes: AppNode[]) {
  for (const n of nodes)
    for (const t of n.data.timeline?.tracks ?? [])
      for (const c of t.clips)
        if (c.type === 'button' && c.activity?.version === 2 && c.activity.kind === 'component')
          if (c.activity.manifest.sdkMajor !== 2)
            throw new AppError(409, 'SDK_VERSION', '旧玩法需要先转换成 Web 包。');
}

export function gameplayLocks(nodes: AppNode[]) {
  return nodes.flatMap((node) => {
    const reason = lockedGameplay(node);
    return reason ? [{ id: node.id, mode: node.data.gameplayMode, reason }] : [];
  });
}
export function assertGameplaySwitches(before: ReturnType<typeof gameplayLocks>, after: AppNode[]) {
  for (const node of before) {
    const next = after.find((n) => n.id === node.id);
    if (next && (node.mode ?? 'native') !== (next.data.gameplayMode ?? 'native')) {
      throw new AppError(409, 'TRACK_LOCKED', node.reason);
    }
  }
}
