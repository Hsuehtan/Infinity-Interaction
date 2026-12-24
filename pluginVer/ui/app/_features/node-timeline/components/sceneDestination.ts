import type { AppNode } from '../../../_types';

export function sceneDestination(
  nodes: AppNode[],
  id: string,
  currentId: string,
  codes?: Map<string, string>,
) {
  const index = nodes.findIndex((node) => node.id === id);
  if (index < 0) return '目标已失效';
  const code = codes?.get(id) ?? '#' + String(index + 1).padStart(3, '0');
  const title = nodes[index].data.title || '未命名场景';
  return (id === currentId ? '回到当前场景 · ' : '') + code + ' ' + title;
}
