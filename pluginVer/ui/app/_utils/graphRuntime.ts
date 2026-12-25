import {normalizeInteractions} from '../../shared/normalize-interactions';
import type { AchievementSystem, AchievementState } from '../../shared/achievements';
import { AppEdge, AppNode, NodeType, OpenFMVGraph, OverlayRect, TimelineClip, TimelineInteractionClip, TimelineMediaClip } from '../_types';
import {
  buildNodeEffects as buildCoreNodeEffects,
  compileNodeTimeline as compileCoreNodeTimeline,
  compileRuntimeGraph as compileCoreRuntimeGraph,
  createRuntime as createCoreRuntime,
  createRuntimeState as createCoreRuntimeState,
  dispatchRuntimeEvent as dispatchCoreRuntimeEvent,
  getActiveTimelineClips as getCoreActiveTimelineClips,
  getActiveTimelineMediaClips as getCoreActiveTimelineMediaClips,
  clampRuntimeTimelineTime as clampCoreRuntimeTimelineTime,
  getEntryNodeId as getCoreEntryNodeId,
  getRuntimeSnapshot as getCoreRuntimeSnapshot,
  getNodeById as getCoreNodeById,
  getNodeText as getCoreNodeText,
  getNodeTitle as getCoreNodeTitle,
  getOutgoingEdges as getCoreOutgoingEdges,
  getTimelineClipOutputHandleId as getCoreTimelineClipOutputHandleId,
  getTimelineClipEndTime as getCoreTimelineClipEndTime,
  getTimelineClipRuntimeEndTime as getCoreTimelineClipRuntimeEndTime,
  getTimelineClips as getCoreTimelineClips,
  getTimelineDuration as getCoreTimelineDuration,
  getTimelineInteractionClips as getCoreTimelineInteractionClips,
  getTimelineMediaClips as getCoreTimelineMediaClips,
  isTimelineClipActive as isCoreTimelineClipActive,
  resolveOutputTargetNodeId as resolveCoreOutputTargetNodeId,
  resolveTimelineClipKeyframes as resolveCoreTimelineClipKeyframes,
  resolveNextNodeId as resolveCoreNextNodeId,
} from './graphRuntimeCore.mjs';

export interface RuntimeChoice {
  input?: string;
  handleId?: string | null;
}

export type RuntimeStatus = 'running' | 'ended';

export interface RuntimeProgram {
  achievementSystem?: AchievementSystem;
  graph: OpenFMVGraph;
  entryNodeId: string | null;
}

export interface RuntimeState {
  practice?: boolean;
  achievements?: AchievementState;
  status: RuntimeStatus;
  currentNodeId: string | null;
  history: string[];
  lastTransition?: {sourceSceneId:string;outputId:string;targetSceneId:string};
  variables: Record<string, unknown>;
  timelineTime: number;
}

export type ActivityValues=Record<string,string|boolean|number|string[]|{x:number;y:number}>;
export type ActivitySession={members?:ActivitySession[];labels?:Record<string,string>;component?:{channel:string;seq:number;mode:"paused"|"playing"};temporal?:import('../../shared/temporal').TemporalState;placement?:string;inputEpoch?:number;invalid?:Record<string,string>;clipId:string;attempt:number;seen:string[];values:ActivityValues;review:boolean;opened:string|null;feedback:string;rejected?:boolean;comparison:string|number;undo:ActivityValues[]};
export type RuntimeEvent =
  | import('../../shared/temporal').TemporalEvent
  | {type:'practice'}
  | {type:'activity.action';action:typeof import('../../shared/activity').actions[number];nodeId:string;visit:number;clipId:string;attempt:number;eventId:string;targetId?:string;point?:{x:number;y:number};value?:unknown}
  | { type: 'runtime.start' }
  | { type: 'restart' }
  | { type: 'continue' }
  | { type: 'navigate'; nodeId: string | null }
  | {type:'component.seek'; nodeId:string; channel:string; visit:number; time:number}
  | { type: 'timeline.seek'; time:number; nodeId:string|null;visit:number }
  | { type: 'timeline.time.update'; time: number; nodeId?: string | null; visit?: number };

export type RuntimeEffect =
  | { type: 'scene'; nodeId: string; nodeType: NodeType; title: string; text: string }
  | { type: 'playMedia'; mediaType: 'video'; src: string; playbackId?: string; poster?: string; timelineStartTime?: number; sourceStart?: number; sourceDuration?: number; duration?: number; timelineDuration?: number; muted?: boolean; rect?: OverlayRect; fit?: 'contain' | 'cover'; opacity?: number; rotation?: number; playbackRate?: number; preservePitch?: boolean; freezeFrameTime?: number }
  | { type: 'playMedia'; mediaType: 'image'; src: string; timelineStartTime?: number; duration?: number; timelineDuration?: number; rect?: OverlayRect; fit?: 'contain' | 'cover'; opacity?: number; rotation?: number }
  | { type: 'playMedia'; mediaType: 'audio'; src: string; timelineStartTime?: number; sourceStart?: number; sourceDuration?: number; duration?: number; timelineDuration?: number; muted?: boolean; volume?: number; playbackRate?: number; preservePitch?: boolean }
  | { type: 'autoNavigate'; targetNodeId: string }
  | { type: 'showContinue'; label: string; targetNodeId: string }
  | { type: 'showRestart' }
  | { type: 'timelinePlayback'; nodeId: string; duration: number }
  | { type: 'timelineOverlay'; nodeId: string; clips: TimelineInteractionClip[]; duration?: number }
  | { type: 'end' };

export interface CompiledRuntimeNodeTimeline {
  nodeId?: string;
  duration: number;
  mediaClips: TimelineMediaClip[];
  visualMediaClips: TimelineMediaClip[];
  interactionClips: TimelineInteractionClip[];
  primaryMediaClip: TimelineMediaClip | null;
}

export interface RuntimeSnapshot {
  gameplayError?:string;
  timedCue?:{text:string;assetId?:string};
  practice?: boolean;
  passed?: Record<string,true>;
  activity?:ActivitySession;
  records?:Record<string,{values:ActivityValues;count:number;exit?:string;reviewData?:unknown;digest?:string}>;
  lastActivityExit?:string;
  lastActivityExits?:Record<string,string>;
  achievementSystem?: AchievementSystem;
  achievements?: AchievementState;
  status: RuntimeStatus;
  currentNodeId: string | null;
  currentNode: AppNode | null;
  history: string[];
  lastTransition?: {sourceSceneId:string;outputId:string;targetSceneId:string};
  variables: Record<string, unknown>;
  timelineTime: number;
  effects: RuntimeEffect[];
}

export interface RuntimeController {
  program: RuntimeProgram;
  start: () => RuntimeSnapshot;
  dispatch: (event: RuntimeEvent) => RuntimeSnapshot;
  getSnapshot: () => RuntimeSnapshot;
}

export const getEntryNodeId = (graph: OpenFMVGraph, preferredEntryNodeId?: string | null): string | null => {
  return getCoreEntryNodeId(graph, preferredEntryNodeId);
};

export const getNodeText = (node: AppNode): string => getCoreNodeText(node);

export const getNodeTitle = (node: AppNode): string => getCoreNodeTitle(node);

export const getOutgoingEdges = (nodeId: string, edges: AppEdge[]): AppEdge[] => getCoreOutgoingEdges(nodeId, edges);

export const resolveNextNodeId = (node: AppNode, edges: AppEdge[], choice: RuntimeChoice = {}): string | null => {
  return resolveCoreNextNodeId(node, edges, choice);
};

export const getNodeById = (nodes: AppNode[], nodeId: string | null | undefined): AppNode | null => {
  return getCoreNodeById(nodes, nodeId);
};

export const getTimelineClipOutputHandleId = (clipId: string, kind: 'click' | 'timeout' = 'click'): string => {
  return getCoreTimelineClipOutputHandleId(clipId, kind);
};

export const getTimelineClips = (node: AppNode): TimelineClip[] => getCoreTimelineClips(node) as TimelineClip[];

export const getTimelineMediaClips = (node: AppNode): TimelineMediaClip[] => getCoreTimelineMediaClips(node) as TimelineMediaClip[];

export const getTimelineInteractionClips = (node: AppNode): TimelineInteractionClip[] => getCoreTimelineInteractionClips(node) as TimelineInteractionClip[];

export const getTimelineClipEndTime = (clip: TimelineClip): number => getCoreTimelineClipEndTime(clip);

export const getTimelineClipRuntimeEndTime = (clip: TimelineClip): number => getCoreTimelineClipRuntimeEndTime(clip);

export const isTimelineClipActive = (clip: TimelineClip, time: number): boolean => isCoreTimelineClipActive(clip, time);

export const resolveTimelineClipKeyframes = <TClip extends TimelineClip>(clip: TClip, timelineTime: number): TClip => {
  return resolveCoreTimelineClipKeyframes(clip, timelineTime) as TClip;
};

export const getActiveTimelineClips = (node: AppNode, time: number): TimelineInteractionClip[] => getCoreActiveTimelineClips(node, time) as TimelineInteractionClip[];

export const getActiveTimelineMediaClips = (node: AppNode, time: number): TimelineMediaClip[] => getCoreActiveTimelineMediaClips(node, time) as TimelineMediaClip[];

export const clampRuntimeTimelineTime = (time: number, duration?: number): number => clampCoreRuntimeTimelineTime(time, duration);

export const getTimelineDuration = (node: AppNode): number => getCoreTimelineDuration(node);

export const compileNodeTimeline = (node: AppNode): CompiledRuntimeNodeTimeline => {
  return compileCoreNodeTimeline(node) as CompiledRuntimeNodeTimeline;
};

export const resolveOutputTargetNodeId = (node: AppNode | null | undefined, edges: AppEdge[], outputId: string): string | null => {
  return resolveCoreOutputTargetNodeId(node, edges, outputId);
};

export const compileRuntimeGraph = (graph: OpenFMVGraph, options: { entryNodeId?: string | null; achievementSystem?: AchievementSystem } = {}): RuntimeProgram => {
  return compileCoreRuntimeGraph(normalizeInteractions(graph), options) as RuntimeProgram;
};

export const createRuntimeState = (program: RuntimeProgram, seed: Partial<RuntimeState> = {}): RuntimeState => {
  return createCoreRuntimeState(program, seed) as RuntimeState;
};

export const buildNodeEffects = (node: AppNode | null | undefined, edges: AppEdge[], timelineTime?: number): RuntimeEffect[] => {
  return buildCoreNodeEffects(node, edges, timelineTime) as RuntimeEffect[];
};

export const getRuntimeSnapshot = (program: RuntimeProgram, state: RuntimeState): RuntimeSnapshot => {
  return getCoreRuntimeSnapshot(program, state) as RuntimeSnapshot;
};

export const dispatchRuntimeEvent = (program: RuntimeProgram, state: RuntimeState, event: RuntimeEvent): RuntimeState => {
  return dispatchCoreRuntimeEvent(program, state, event) as RuntimeState;
};

export const createRuntime = (graph: OpenFMVGraph, options: { entryNodeId?: string | null; achievementSystem?: AchievementSystem; checkpoint?: import("../../shared/checkpoints").Checkpoint; initialState?: Partial<RuntimeState> } = {}): RuntimeController => {
  return createCoreRuntime(normalizeInteractions(graph), options) as RuntimeController;
};
