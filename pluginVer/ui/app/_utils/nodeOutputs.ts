import { activityRoutes } from '../../shared/activity';
import type { AppNode, TimelineInteractionClip } from '../_types';

export const NODE_DEFAULT_OUTPUT_ID = 'node:default';

export type NodeOutputKind = 'default' | 'activity' | 'timeout';

export interface NodeOutput {
  id: string;
  label: string;
  kind: NodeOutputKind;
  clipId?: string;
}

export const getTimelineClipOutputHandleId = (clipId:string, exitId='click') =>
  'activity:'+clipId+':'+exitId;

const isEnabledButtonClip = (clip: unknown): clip is TimelineInteractionClip => {
  const value = clip as Partial<TimelineInteractionClip> | null | undefined;
  return value?.type === 'button' && value.enabled !== false && value.hidden !== true;
};

export const getNodeOutputs = (node: AppNode): NodeOutput[] => {
  const outputs: NodeOutput[] = node.type === 'end'
    ? []
    : [{ id: NODE_DEFAULT_OUTPUT_ID, label: 'Default', kind: 'default' }];

  node.data.timeline?.tracks?.forEach((track) => {
    if (track.hidden || track.type !== 'interaction') return;
    track.clips.forEach((clip) => {
      if (!isEnabledButtonClip(clip)) return;
      if (!clip.activity) return;
      for(const route of activityRoutes(clip.activity)) if(!route.resume)
        outputs.push({id:getTimelineClipOutputHandleId(clip.id,route.id),label:route.name,
          kind:clip.activity.version===2&&route.id===clip.activity.timeout?.id?'timeout':'activity',clipId:clip.id});
    });
  });

  return outputs;
};

export const getNodeOutputIds = (node: AppNode) => new Set(getNodeOutputs(node).map((output) => output.id));

export const isValidNodeOutputHandle = (node: AppNode | undefined, sourceHandle?: string | null) => {
  if (!node || !sourceHandle) return false;
  return getNodeOutputIds(node).has(sourceHandle);
};
