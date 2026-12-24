// Same player, checkpoint controller and SDK host as author preview; no editor session or account.
import React, { useMemo } from 'react';
import type { CloudProject } from './app/infinite/model';
import { usePlayerStore } from './app/_store/usePlayerStore';
import { useRuntimeSessionStore } from './app/_features/runtime-session/store';
import PlayerOverlay from './app/_components/player/PlayerOverlay';
import { RememberPlayer } from './app/_features/playback-save/PlayerProgress';
import { compileRuntimeGraph } from './app/_utils/graphRuntime';

export default function Standalone({project}: {project:CloudProject & {localVersion?:string}}) {
  const playing = usePlayerStore(s=>s.isPlaying);
  const achievementSystem = useMemo(()=>({
    ...(project.achievements ?? {version:1 as const,definitions:[],components:[]}),
    assetUrls: Object.fromEntries(project.assets.map(a=>[a.id,a.path])),
  }),[project]);
  const player = <PlayerOverlay componentBase="./components"/>;
  if (project.checkpoints?.enabled) {
    const scope = {environment:'offline' as const, player:'local', workId:project.id,
      versionId:project.localVersion ?? String(project.revision)};
    return <RememberPlayer key={JSON.stringify(scope)} title={project.title}
      context={{scope,program:compileRuntimeGraph(project.graph,{achievementSystem}),policy:project.checkpoints}}>
      {player}
    </RememberPlayer>;
  }
  if (playing) return player;
  return <section className="published-landing">
    <h1>{project.title}</h1>
    <button type="button" className="rounded-full bg-white px-6 py-3 text-black" onClick={()=>{
      useRuntimeSessionStore.getState().start(project.graph,{achievementSystem});
      usePlayerStore.getState().setIsPlaying(true);
    }}>开始游戏</button>
  </section>;
}
