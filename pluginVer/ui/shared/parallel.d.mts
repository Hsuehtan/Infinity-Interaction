import type { NodeTimeline, TimelineInteractionClip } from '../app/_types';
export type InteractionGroup = {clips:TimelineInteractionClip[]; start:number; end:number};
export function interactionGroups(timeline: NodeTimeline | undefined | null): InteractionGroup[];
