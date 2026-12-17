'use client';
import {normalizeDocument} from '../../../shared/normalize-interactions';
import { useEffect, useRef, useMemo } from 'react';
import { useRuntimeSessionStore } from '../../_features/runtime-session/store';
import { usePlayerStore } from '../../_store/usePlayerStore';
import PlayerOverlay from '../../_components/player/PlayerOverlay';
import { RememberPlayer } from '../../_features/playback-save/PlayerProgress';
import { compileRuntimeGraph } from '../../_utils/graphRuntime';
import type { PlaybackSnapshot } from '../../../shared/publishing';

export default function PublishedPlayer({
  snapshot: original,
  versionId,
  workId,
  offline = false,
}: {
  snapshot: PlaybackSnapshot;
  versionId?: string;
  workId?: string;
  offline?: boolean;
}) {
  const snapshot=useMemo(()=>{
    const next=normalizeDocument(original);
    // Early signed snapshots stored the public/relative image URL on the button.
    // Move it into the same resolver used for current target and option images.
    for(const n of original.graph.nodes) for(const track of n.data.timeline?.tracks??[]) {
      for(const clip of track.clips) {
        if(clip.type!=='button')continue;
        const id=clip.style?.backgroundImageAssetId;
        const src=clip.style?.backgroundImageSrc;
        if(!id||!src||!(src.startsWith('/api/published/')||src.startsWith('./assets/')))continue;
        next.achievements??={version:1,definitions:[],components:[]};
        next.achievements.assetUrls??={};
        next.achievements.assetUrls[id]=src;
      }
    }
    return next;
  },[original]);
  const startButton = useRef<HTMLButtonElement>(null);
  const playing = usePlayerStore((state) => state.isPlaying);
  useEffect(
    () => () => {
      useRuntimeSessionStore.getState().stop();
      usePlayerStore.getState().reset();
    },
    [],
  );
  useEffect(() => {
    if (!playing) startButton.current?.focus();
  }, [playing]);
  const start = (practice = false) => {
    usePlayerStore.getState().reset();
    usePlayerStore.getState().setIsPlaying(true);
    useRuntimeSessionStore
      .getState()
      .start(snapshot.graph, { achievementSystem: snapshot.achievements, initialState: { practice } });
  };
  const practice = snapshot.graph.nodes.some((n) =>
    n.data.timeline?.tracks.some((t) =>
      t.clips.some((c) => c.type === 'button' && c.activity?.version === 2 && c.activity.kind === 'native'),
    ),
  );
  const overlay = (
    <PlayerOverlay
      componentBase={
        offline ? './components' : versionId ? '/api/published/' + versionId + '/components' : undefined
      }
      aspectRatio={snapshot.ratio === '9:16' ? 9 / 16 : snapshot.ratio === '1:1' ? 1 : 16 / 9}
    />
  );
  if (snapshot.checkpoints?.enabled && versionId && workId) {
    return (
      <main>
        <RememberPlayer
          key={versionId}
          title={snapshot.title}
          practice={practice}
          context={{
            policy: snapshot.checkpoints,
            original:original.interactionVersion===7?undefined:original,
            scope: { environment: offline ? 'offline' : 'published', versionId, workId, player: 'anonymous' },
            program: compileRuntimeGraph(snapshot.graph, { achievementSystem: snapshot.achievements }),
          }}
        >
          {overlay}
        </RememberPlayer>
      </main>
    );
  }
  return (
    <main>
      <section className="published-landing" inert={playing} aria-hidden={playing}>
        <h1>{snapshot.title}</h1>
        <p>点击开始体验。作品包含视频与声音。</p>
        <button ref={startButton} className="primary" onClick={() => start()} disabled={playing}>
          开始体验
        </button>
        {practice && (
          <button className="min-h-11" onClick={() => start(true)} disabled={playing}>
            练习（不存档、不计成绩）
          </button>
        )}
        <small>由 Infinite Interaction 制作 · 基于 OpenFMV</small>
      </section>
      {overlay}
    </main>
  );
}
