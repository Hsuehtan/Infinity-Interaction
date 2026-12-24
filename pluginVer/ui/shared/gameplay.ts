import type { AppNode } from '../app/_types';

export type GameplayMode = 'native' | 'external';
export type GameplayIssue = {
  code: string;
  nodeId: string;
  trackId?: string;
  clipId?: string;
  message: string;
  severity: 'error';
};

// Only for unversioned reads and historical imports. Never infer a mode from proposed edits.
export function restoreGameplayModes(nodes: AppNode[]) {
  for (const node of nodes) {
    if (node.data.gameplayMode !== undefined) continue;
    node.data.gameplayMode = node.data.timeline?.tracks.some((t) =>
      t.clips.some(
        (c) => c.type === 'button' && c.activity?.version === 2 && c.activity.kind === 'component',
      ),
    )
      ? 'external'
      : 'native';
  }
}

export function gameplayIssues(nodes: AppNode[]): GameplayIssue[] {
  const issues: GameplayIssue[] = [];
  for (const node of nodes) {
    const mode = node.data.gameplayMode ?? 'native';
    const windows: { id: string; track: string; start: number; end: number }[] = [];
    function issue(message: string, trackId?: string, clipId?: string) {
      issues.push({
        code: 'SCENE_GAMEPLAY_CONFLICT',
        nodeId: node.id,
        trackId,
        clipId,
        severity: 'error',
        message: [node.data.title || node.id, trackId, clipId, message].filter(Boolean).join(' · '),
      });
    }
    if (mode !== 'native' && mode !== 'external') issue('请选择原生玩法或外部玩法');
    for (const track of node.data.timeline?.tracks ?? [])
      for (const c of track.clips) {
        if (c.type !== 'button') continue;
        const external = c.activity?.version === 2 && c.activity.kind === 'component';
        if (external !== (mode === 'external'))
          issue(
            external
              ? '原生场景不能放外部玩法。请整幕切换后再添加。'
              : '外部场景不能保留原生互动。请在同一次修改中移除或替换。',
            track.id,
            c.id,
          );
        if (external)
          windows.push({
            id: c.id,
            track: track.id,
            start: c.startTime,
            end: Math.round((c.startTime + c.duration) * 1e9) / 1e9,
          });
      }
    windows.sort((a, b) => a.start - b.start);
    for (let i = 1; i < windows.length; i++)
      if (windows[i].start < windows[i - 1].end)
        issue('外部玩法与 ' + windows[i - 1].id + ' 重叠，请错开两个片段。', windows[i].track, windows[i].id);
  }
  return issues;
}

export function lockedGameplay(node: AppNode) {
  const locked = node.data.timeline?.tracks.find((t) => t.locked && t.clips.some((c) => c.type === 'button'));
  return locked ? '「' + (locked.name || '互动轨') + '」已锁定，请先在时间线解锁该轨道，再切换玩法。' : '';
}
