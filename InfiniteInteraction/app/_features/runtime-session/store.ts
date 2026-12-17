import type { AchievementSystem } from '@/shared/achievements';
import { create } from 'zustand';

import { OpenFMVGraph } from '@/app/_types';
import { createRuntime, RuntimeController, RuntimeEvent, RuntimeSnapshot, RuntimeState } from '@/app/_utils/graphRuntime';

export interface RuntimeSessionStartOptions {
  achievementSystem?: AchievementSystem;
  entryNodeId?: string | null;
  checkpoint?: import("@/shared/checkpoints").Checkpoint;
  initialState?: Partial<RuntimeState>;
}

export interface RuntimeSessionState {
  runtime: RuntimeController | null;
  snapshot: RuntimeSnapshot | null;
  snapshotVersion: number;
  isActive: boolean;
  start: (graph: OpenFMVGraph, options?: RuntimeSessionStartOptions) => RuntimeSnapshot | null;
  dispatch: (event: RuntimeEvent) => RuntimeSnapshot | null;
  stop: () => void;
}

const TIMELINE_UPDATE_EPSILON = 0.02;

const cloneGraph = (graph: OpenFMVGraph): OpenFMVGraph => (
  JSON.parse(JSON.stringify(graph)) as OpenFMVGraph
);

const getSnapshotSignature = (snapshot: RuntimeSnapshot | null) => {
  if (!snapshot) return '';
  return JSON.stringify({
    practice:snapshot.practice, passed:snapshot.passed,
    status: snapshot.status,
    currentNodeId: snapshot.currentNodeId,
    history: snapshot.history,
    variables: snapshot.variables,
    achievements: snapshot.achievements,
    activity:snapshot.activity,records:snapshot.records,lastActivityExit:snapshot.lastActivityExit,
    timelineTime: snapshot.timelineTime,
    effects: snapshot.effects,
  });
};

const shouldIgnoreRuntimeEvent = (snapshot: RuntimeSnapshot | null, event: RuntimeEvent) => {
  if (event.type !== 'timeline.time.update') return false;
  if (!snapshot || snapshot.activity?.component || snapshot.activity?.temporal) return false;
  if(snapshot.effects.some(e=>e.type==='timelinePlayback'&&snapshot.timelineTime<e.duration&&event.time>=e.duration))return false;
  if(snapshot.currentNode?.data.timeline?.tracks.some(t=>t.clips.some(c=>c.type==='button'&&((c.activity&&c.startTime>snapshot.timelineTime&&event.time>=c.startTime)||(c.activity?.version===2&&snapshot.timelineTime<c.startTime+c.duration&&event.time>=c.startTime+c.duration)))))return false;
  return Number.isFinite(event.time) && Math.abs(event.time - snapshot.timelineTime) <= TIMELINE_UPDATE_EPSILON;
};

function applyEvent(get:()=>RuntimeSessionState,set:(patch:Partial<RuntimeSessionState>)=>void,event:RuntimeEvent){
    const current = get();
    if (!current.runtime || !current.snapshot) return current.snapshot;
    if (shouldIgnoreRuntimeEvent(current.snapshot, event)) return current.snapshot;

    const nextSnapshot = current.runtime.dispatch(event);
    if (getSnapshotSignature(nextSnapshot) === getSnapshotSignature(current.snapshot)) {
      return current.snapshot;
    }

    set({
      snapshot: nextSnapshot,
      snapshotVersion: current.snapshotVersion + 1,
      isActive: true,
    });
    return nextSnapshot;
  }

export const createRuntimeSessionStateCreator = () => (
  set: (partial: RuntimeSessionState | Partial<RuntimeSessionState> | ((state: RuntimeSessionState) => RuntimeSessionState | Partial<RuntimeSessionState>)) => void,
  get: () => RuntimeSessionState
): RuntimeSessionState => ({
  runtime: null,
  snapshot: null,
  snapshotVersion: 0,
  isActive: false,

  start: (graph, options = {}) => {
    if (graph.nodes.length === 0) {
      set({ runtime: null, snapshot: null, snapshotVersion: 0, isActive: false });
      return null;
    }

    const runtime = createRuntime(cloneGraph(graph), options);
    const snapshot = runtime.start();
    // Event closures held by a previous overlay cannot mutate a newly started or restored run.
    const dispatch:RuntimeSessionState['dispatch']=event=>get().runtime===runtime?applyEvent(get,set,event):get().snapshot;
    set({
      dispatch,
      runtime,
      snapshot,
      snapshotVersion: 1,
      isActive: true,
    });
    return snapshot;
  },

  dispatch: (event) => applyEvent(get,set,event),

  stop: () => {
    set({
      runtime: null,
      snapshot: null,
      snapshotVersion: 0,
      isActive: false,
    });
  },
});

export const useRuntimeSessionStore = create<RuntimeSessionState>()(
  createRuntimeSessionStateCreator()
);
