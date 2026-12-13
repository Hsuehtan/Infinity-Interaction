import type { OpenFMVAsset } from '../_types';
import { api } from './client';

export type FrameExtractionOperation = {
  commandId: string; projectId: string; nodeId: string; clipId: string; edge: 'first' | 'last'; baseRevision?: number;
};
export async function requestClipFrame(operation: FrameExtractionOperation, ports: {
  flush(): Promise<boolean>;
  current(): { id: string; revision: number } | null;
  dirty(): boolean;
}) {
  // Preserve the complete submitted request across network errors, including its revision.
  if (operation.baseRevision === undefined) {
    if (!await ports.flush() || ports.dirty()) throw new Error('请先完成项目保存，再抽取图片。');
    const project = ports.current();
    if (!project || project.id !== operation.projectId) throw new Error('当前项目已改变，请重新选择视频片段。');
    operation.baseRevision = project.revision;
  }
  const { projectId, ...body } = operation;
  return api<{asset: OpenFMVAsset}>(`/api/projects/${projectId}/extract-frame`, { method: 'POST', body: JSON.stringify(body) });
}
