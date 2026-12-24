// Freeze only runtime fields. The editable document, paths and author extensions stay in the project.
import {runtimeTimeline} from './localOps';
import {activitySchema,activityAssets} from './shared/activity';
import {achievementSystemSchema,componentAssetIds} from './shared/achievements';
import {subtitleRows} from './shared/subtitles';
import {getNodeOutputIds} from './app/_utils/nodeOutputs';
import {achievementReferences} from './shared/achievements';
import {reachableNodeIds,validateProject} from './shared/validate-project';
import {retainCheckpoints,checkpointIssues,checkpointPolicySchema} from './shared/checkpoint-policy';

export function film(state:any) {
  const p=state.project, ids=new Set<string>(), widgets=new Set<string>(), packages=new Set<string>();
  const visible=(row:any)=>row.enabled!==false&&!row.disabled&&!row.hidden;
  const paths=new Map<string,string>(p.assets.map((a:any)=>[a.id,a.id]));
  const candidates=p.graph.nodes.map(({id,type,data}:any)=>{
    const timeline=runtimeTimeline(data.timeline??{version:2,tracks:[],duration:0},paths);
    timeline.bookmarks=[];
    const rendered=new Set(subtitleRows(timeline).map(r=>r.cue));
    const subtitles=(timeline.subtitleTracks??[]).filter(visible).map(t=>({
      id:t.id,type:t.type,clips:t.clips.filter(c=>rendered.has(c)).map(({id,type,text,position,startTime,duration,mediaClipId})=>({id,type,text,position,startTime,duration,mediaClipId})),
    }));
    delete timeline.subtitleTracks;
    timeline.tracks=timeline.tracks.filter(visible).map(t=>{
      t.name=''; t.clips=t.clips.filter(visible);
      for(const c of t.clips) {
        delete c.authorAlias;delete c.name;
        if(c.type==='button'){
          const a=c.activity=activitySchema.parse(c.activity);
          if(a.version===1){
            a.targets=a.targets.filter(visible);
            for(const t of a.targets)if(t.options){
              t.options=t.options.filter(visible);
              for(const o of t.options)delete o.authorAlias;
            }
            const possible=(guard?:{field:string;equals:unknown})=>{
              if(!guard)return true;
              const target=a.targets.find(t=>t.id===guard.field);
              return target && (target.kind!=='select'||target.options?.some(o=>o.id===guard.equals));
            };
            for(let n=a.targets.length;n>0;n--){
              const kept=a.targets.filter(t=>possible(t.when));
              if(kept.length===a.targets.length)break;
              a.targets=kept;
            }
            a.exits=a.exits.filter(e=>possible(e.when));
          }else if(a.kind==='native'){
            a.targets=a.targets.filter(visible);
            for(const t of a.targets)delete t.authorAlias;
            a.exits=a.exits.filter(e=>!e.when||a.targets.some(t=>t.id===e.when?.field));
          }
        }
      }
      return t;
    });
    return {id,type,position:{x:0,y:0},data:{type,title:data.title,gameplayMode:data.gameplayMode,timeline,subtitles}};
  });
  const handles=new Map<string,Set<string>>(candidates.map((n:any)=>[n.id,getNodeOutputIds(n)]));
  const routes=p.graph.edges.filter((e:any)=>handles.get(e.source)?.has(e.sourceHandle??'node:default'))
    .map(({id,source,sourceHandle,target}:any)=>({id,source,sourceHandle,target}));
  const reachable=reachableNodeIds({nodes:candidates,edges:routes});
  const nodes=candidates.filter((n:any)=>reachable.has(n.id));
  const edges=routes.filter((e:any)=>reachable.has(e.source)&&reachable.has(e.target));
  for(const n of nodes)for(const t of n.data.timeline.tracks)for(const c of t.clips){
    if(c.type==='button'){
      const a=c.activity;
      if(a.version===2&&a.kind==='component')packages.add(a.digest);
      for(const item of activityAssets(a))ids.add(item.id);
    }else if(c.type==='achievement')widgets.add(c.componentId);
    else if(c.assetId)ids.add(c.assetId);
  }
  const graph={nodes,edges};
  const achievements=p.achievements?achievementSystemSchema.parse(p.achievements):undefined;
  if(achievements){
    achievements.components=achievements.components.filter(c=>widgets.has(c.id));
    for(const c of achievements.components)c.layers=c.layers.filter(l=>l.visible);
    achievements.definitions=achievements.definitions.filter(d=>achievementReferences(achievements,graph,'definition',d.id).length>0);
    for(const c of achievements.components) for(const id of componentAssetIds(c))ids.add(id);
  }
  const checkpoints=p.checkpoints?retainCheckpoints(checkpointPolicySchema.parse(p.checkpoints),graph):undefined;
  const media:any={};
  const assets=p.assets.filter((a:any)=>ids.has(a.id)).map(({id,type}:any)=>{
    const f=state.media[id];
    const url='./assets/'+f.digest;
    media[id]={...f,url};
    return {id,type,relativePath:url,metadata:{mime:f.mime,duration:f.duration,hasAudio:f.hasAudio}};
  });
  const issues=[...validateProject(graph,assets,null,achievements),...checkpointIssues(graph,checkpoints)].filter(i=>i.severity==='error');
  for(const n of nodes){
    const tl=n.data.timeline;
    for(const t of tl.tracks) for(const c of t.clips){
      delete c.src;
      if(c.type==='video'||c.type==='audio')c.sourceSpan=c.sourceDuration;
    }
    tl.tracks.push(...n.data.subtitles);delete n.data.subtitles;
  }
  return {issues,packages:[...packages],state:{revision:state.revision,media,project:{id:p.id,title:p.title,settings:{ratio:p.settings.ratio,language:p.settings.language},graph,assets,achievements,checkpoints}}};
}
