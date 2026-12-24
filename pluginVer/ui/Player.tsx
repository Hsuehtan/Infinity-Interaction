// The same author preview path as InfiniteInteraction/app/infinite/Workbench.tsx.
// Use an immutable snapshot after saving and resolve media through local project assets.
import React, { useCallback, useEffect, useState } from 'react';
import type { CloudProject } from './app/infinite/model';
import { inspectPreview, trialGraph } from './app/infinite/preview-scope';
import { usePlayerStore } from './app/_store/usePlayerStore';
import { useProjectSessionStore } from './app/_features/project-session/store';
import { useRuntimeSessionStore } from './app/_features/runtime-session/store';
import PlayerOverlay from './app/_components/player/PlayerOverlay';
import type { ProjectIssue } from './shared/validate-project';

import { RememberPlayer } from './app/_features/playback-save/PlayerProgress';
import type { SaveContext } from './app/_features/playback-save/slot';
import { compileRuntimeGraph } from './app/_utils/graphRuntime';

type Options = {
  project: CloudProject | null;
  current?: React.RefObject<CloudProject | null>;
  codes?: Map<string,string>;
  flush(): Promise<boolean>;
  onBlocked(): void;
  onEdit(nodeId: string, clipId?: string): void;
};

export function useLocalPreview({project, current, codes, flush, onBlocked, onEdit}: Options) {
  const [savePreview, setSavePreview] = useState<SaveContext|null>(null);
  const playing = usePlayerStore(s => s.isPlaying);
  const [stops, setStops] = useState<Map<string,ProjectIssue>>(new Map());
  const startPreview = useCallback(async (entryNodeId?: string | null, clipId?: string) => {
    if (!project || !await flush()) return;
    const session = useProjectSessionStore.getState();
    if (session.dirty || session.projectId !== project.id) return;
    const graph = session.getGraphSnapshot();
    const base = {...(current?.current ?? project), graph, assets: session.assets};
    const {blocking, stops} = inspectPreview(base, graph, entryNodeId);
    if (blocking.length) { onBlocked(); return; }
    setStops(stops);
    const clip = graph.nodes.find(n => n.id === entryNodeId)?.data.timeline?.tracks
      .flatMap(t => t.clips).find(c => c.id === clipId);
    const achievementSystem = {
      ...(base.achievements ?? {version: 1 as const, definitions: [], components: []}),
      assetUrls: Object.fromEntries(base.assets.filter(a => !a.metadata?.missing).map(a => [a.id, a.path])),
    };
    if (!entryNodeId && !clip && base.checkpoints?.enabled) {
      setSavePreview({ scope: { environment:'preview', player:'local', workId:base.id, versionId:base.localVersion ?? String(base.revision) },
        program: compileRuntimeGraph(graph,{ achievementSystem }), policy:base.checkpoints });
      return;
    }
    setSavePreview(null);
    usePlayerStore.getState().setIsPlaying(true);
    useRuntimeSessionStore.getState().start(trialGraph(graph, stops), {
      entryNodeId, achievementSystem,
      initialState: clip ? { timelineTime: clip.startTime } : undefined,
    });
  }, [project, current, flush, onBlocked]);

  useEffect(() => {
    const test = (event: Event) => {
      const { nodeId, clipId } = (event as CustomEvent<{ nodeId:string; clipId:string }>).detail;
      void startPreview(nodeId, clipId);
    };
    window.addEventListener('interaction:test', test);
    return () => window.removeEventListener('interaction:test', test);
  }, [startPreview]);
  const overlay = project ? <PlayerOverlay componentBase="./components" author={{title:project.title, codes, stops, edit:onEdit}}/> : null;
  const player = savePreview && project?.id === savePreview.scope.workId && (project.localVersion ?? String(project.revision)) === savePreview.scope.versionId
    ? <RememberPlayer key={JSON.stringify(savePreview.scope)} title={project.title+' · 试玩'} context={savePreview}
        practice={savePreview.program.graph.nodes.some(n=>n.data.timeline?.tracks.some(t=>t.clips.some(c=>c.type==='button'&&c.activity?.version===2&&c.activity.kind==='native')))}
        close={()=>setSavePreview(null)}>{overlay}</RememberPlayer> : overlay;
  return { startPreview, player, playing };
}
