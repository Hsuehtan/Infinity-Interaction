import { gameplayIssues } from './gameplay';
import {interactionGroups} from './parallel.mjs';

import {missingResources} from './component';
import {temporalDiagnostics} from './temporal';
import {activityReferences,activitySchema,activityAssets,activityExitIssues} from './activity';
import { achievementSystemSchema, emptyAchievements, componentAchievementIds, componentAssetIds, achievementActionsSchema, type AchievementSystem } from './achievements';
import type { OpenFMVAsset, OpenFMVGraph, TimelineInteractionClip } from '../app/_types';
import { getNodeOutputs } from '../app/_utils/timelineOutputEdges';
export type ProjectIssue = { code:string; message:string; nodeId?:string; clipId?:string; severity:'error'|'warning' };
export function reachableNodeIds(graph: OpenFMVGraph, entryNodeId?: string | null) {
  const nodes = new Set(graph.nodes.map(node => node.id));
  const entry = entryNodeId ?? graph.nodes.find(node => node.type === 'start')?.id;
  const reachable = new Set<string>(), pending = entry ? [entry] : [];
  while (pending.length) {
    const id = pending.pop()!;
    if (!nodes.has(id) || reachable.has(id)) continue;
    reachable.add(id);
    for (const edge of graph.edges) if (edge.source === id) pending.push(edge.target);
  }
  return reachable;
}
export function validateProject(graph: OpenFMVGraph, assets: OpenFMVAsset[], entryNodeId?:string|null, achievementSystem?:AchievementSystem): ProjectIssue[] {
  const issues:ProjectIssue[] = gameplayIssues(graph.nodes);
  const system=achievementSystem??emptyAchievements();
  const parsedSystem=achievementSystemSchema.safeParse({version:system.version,definitions:system.definitions,components:system.components});
  if(!parsedSystem.success)return parsedSystem.error.issues.map(issue=>({code:'ACHIEVEMENT_SCHEMA',severity:'error' as const,message:`成就配置 ${issue.path.join('.')}: ${issue.message}`}));
  const definitionIds=new Set(system.definitions.map(d=>d.id));
  if(definitionIds.size!==system.definitions.length||new Set(system.components.map(c=>c.id)).size!==system.components.length)issues.push({code:'ACHIEVEMENT_DUPLICATE',severity:'error',message:'成就或组件身份重复。'});
  for(const component of system.components){
    if(componentAchievementIds(component).some(id=>!definitionIds.has(id)))issues.push({code:'ACHIEVEMENT_BINDING',severity:'error',message:`组件 ${component.name} 引用不存在的成就。`});
    if(componentAssetIds(component).some(id=>!assets.some(asset=>asset.id===id&&asset.metadata?.mime==='image/svg+xml')))issues.push({code:'ACHIEVEMENT_ASSET',severity:'error',message:`组件 ${component.name} 的 SVG 素材不可用。`});
  }
  const nodes = new Map(graph.nodes.map(n=>[n.id,n])), ready = new Map(assets.map(a=>[a.id,a]));
  const starts = graph.nodes.filter(n=>n.type==='start');
  const entry = entryNodeId ? nodes.get(entryNodeId) : starts[0];
  if (!entry || (!entryNodeId && starts.length!==1)) return [...issues,{code:'ENTRY',message:'作品需要一个明确的开始场景。',severity:'error'}];
  const reachable = reachableNodeIds(graph, entry.id);
  issues.push(...activityReferences(entryNodeId ? graph.nodes : graph.nodes.filter(n=>reachable.has(n.id)),true).filter(issue=>reachable.has(issue.nodeId)));
  for (const id of reachable) {
    const node=nodes.get(id)!; const title=node.data.title || '未命名场景';
    const add=(code:string,message:string,clipId?:string,severity:'error'|'warning'='error')=>issues.push({code,message:`${title}：${message}`,nodeId:id,clipId,severity});
    const clips=(node.data.timeline?.tracks??[]).filter(t=>!t.hidden).flatMap(t=>t.clips).filter(c=>c.enabled&&!c.hidden);
    const interactions=clips.filter((c):c is TimelineInteractionClip=>c.type==='button');
    const mediaById=new Map(clips.filter(clip=>clip.type!=='button').map(clip=>[clip.id,clip]));
    const duration = node.data.timeline?.duration;
    if (node.data.timeline && (!Number.isFinite(duration) || duration! < 0)) add('TIME', '场景时长无效。');
    for(const clip of clips) {
      if (!Number.isFinite(clip.startTime) || clip.startTime < 0 || !Number.isFinite(clip.duration) || clip.duration <= 0 || clip.startTime + clip.duration > (duration ?? 0) + 0.001) add('TIME', '片段时间超出场景范围。', clip.id);
      if(clip.type==='achievement') {
        const component=system.components.find(c=>c.id===clip.componentId);
        if(!component)add('COMPONENT','成就组件不存在。',clip.id);
        else {
          if(componentAchievementIds(component).some(id=>!system.definitions.some(d=>d.id===id)))add('ACHIEVEMENT','组件的成就绑定已失效。',clip.id);
          if(componentAssetIds(component).some(id=>!ready.has(id)||ready.get(id)?.metadata?.mime!=='image/svg+xml'))add('ASSET','组件的 SVG 素材不可用。',clip.id);
        }
      } else if(clip.type!=='button') { if(!clip.assetId || !ready.has(clip.assetId)) add('ASSET','片段引用的素材不可用。',clip.id); }
      else {
        if(!clip.activity) add('ACTIVITY','缺少互动配置，请刷新工程。',clip.id);
        else {
          const parsed=activitySchema.safeParse(clip.activity);
          if(!parsed.success)for(const issue of parsed.error.issues)add('ACTIVITY',issue.path.join('.')+' '+issue.message,clip.id);
          else {
            const a=parsed.data;
            for(const message of activityExitIssues(a))add('ACTIVITY_EXIT',message,clip.id);
            for(const item of activityAssets(a))if(ready.get(item.id)?.type!==item.type)add('ACTIVITY_ASSET','互动素材不可用 '+item.id,clip.id);
            const conditionalEffects = a.version===1 ?
              a.targets.flatMap(t=>t.options?.flatMap(o=>o.effects??[])??[]) :
              a.kind==='native' ? a.targets.flatMap(t=>t.effects??[]) : [];
            if([...(a.effects??[]),...conditionalEffects].some(e=>!definitionIds.has(e.achievementId)))add('ACTIVITY_EFFECT','互动引用的成就不存在',clip.id);
            if(a.version===2){
              if(a.kind==='component'){
                for(const slot of missingResources(a))add('COMPONENT_RESOURCE','请绑定组件资源 '+slot,clip.id);
                for(const slot of Object.keys(a.manifest.inputs??{}))if(!a.inputs[slot])add('COMPONENT_INPUT','请绑定输入 '+slot,clip.id);
              }
              else for(const message of temporalDiagnostics(a,clip.duration,clip.startTime))add('TEMPORAL',message,clip.id);
            }
          }
        }
        if(clip.achievementActions){const actions=achievementActionsSchema.safeParse(clip.achievementActions);if(!actions.success)add('ACHIEVEMENT_FORMULA','成就公式无效。',clip.id);else if([...actions.data.success,...actions.data.timeout].some(e=>!system.definitions.some(d=>d.id===e.achievementId)))add('ACHIEVEMENT','互动的成就绑定已失效。',clip.id);}
        if(!clip.label.trim()) add('LABEL','请填写互动提示或选项文字。',clip.id);
        if(clip.reviewRequired==='position') add('MEDIA_REVIEW','关联视频已替换，请核对互动区域位置与时机。',clip.id);
        const related=clip.relatedMediaClipId?mediaById.get(clip.relatedMediaClipId):undefined;
        if(clip.relatedMediaClipId&&!related) add('INTERACTION_MEDIA_MISSING','关联媒体片段不可用，请重新选择或移除关联。',clip.id);
        if(related&&(clip.startTime<related.startTime-0.001||clip.startTime+clip.duration>related.startTime+related.duration+0.001)) add('INTERACTION_MEDIA_TIME','互动窗口超出关联媒体片段，请调整时机。',clip.id);
        if(clip.rect.x<0 || clip.rect.y<0 || clip.rect.width<=0 || clip.rect.height<=0 || clip.rect.x+clip.rect.width>1.001 || clip.rect.y+clip.rect.height>1.001) add('REGION','互动矩形需位于画面内。',clip.id);

      }
    }
    const tracks=node.data.timeline?.tracks??[];
    const trackByClip=new Map(tracks.flatMap(track=>track.clips.map(c=>[c,track] as const)));
    const windows=interactionGroups(node.data.timeline);
    const compatible=new Set(windows.flatMap(group=>group.clips));
    const branchTarget=(clip:TimelineInteractionClip,route:{id:string;resume?:boolean})=>route.resume?null:
      graph.edges.find(e=>e.source===id && e.sourceHandle==='activity:'+clip.id+':'+route.id)?.target;
    const escapes=interactions.filter(c=>c.activity?.escape);
    if(escapes.length>1 && new Set(escapes.map(c=>branchTarget(c,c.activity!.escape!))).size>1)
      add('ACTIVITY_ESCAPE','常驻退出指向不同场景，请统一退出去向或只保留一个常驻退出。',escapes[0].id);
    const label=(c:TimelineInteractionClip)=>c.authorAlias || c.label;
    for(let i=0;i<interactions.length;i++) for(let j=i+1;j<interactions.length;j++) {
      const a=interactions[i],b=interactions[j];

      const start=Math.max(a.startTime,b.startTime);
      const end=Math.round(Math.min(a.startTime+a.duration,b.startTime+b.duration)*1e9)/1e9;
      if(start>=end) continue;
      const same=trackByClip.get(a)===trackByClip.get(b);
      if(!same && compatible.has(a) && compatible.has(b)) continue;
      const reason=same?'同一轨道的操作不能重叠，请移到不同互动轨或错开时间':
        [a,b].some(c=>c.activity?.version===2&&c.activity.kind==='component')?'自定义组件有独立的提交与退出，请错开时间':
        [a,b].some(c=>c.activity?.version===2)?'计时操作有独立的超时结算，请错开时间':
        '请检查互动配置或错开时间';
      add('OVERLAP',`“${label(a)}”与“${label(b)}”的操作窗口重叠。${reason}。`,a.id);
    }
    for(const group of windows){
      if(group.clips.length<2)continue;
      const cancels=group.clips.flatMap(c=>c.activity?.version===1 && c.activity.cancel ? [{clip:c,target:branchTarget(c,c.activity.cancel)}]:[]);
      if(new Set(cancels.map(c=>c.target)).size>1)
        add('ACTIVITY_CANCEL',cancels.map(c=>label(c.clip)).join('、')+' 的取消去向不一致，请统一取消去向或只保留一个取消操作。',cancels[0].clip.id);
      const destinations=new Map<string,Set<string>>();
      for(const clip of group.clips){
        const activity=clip.activity;
        if(activity?.version!==1||!Array.isArray(activity.exits))continue;
        const explicit=new Set<string>();
        for(const exit of activity.exits){
          if(!exit || exit.resume)continue;
          const to=branchTarget(clip,exit);
          if(to)explicit.add(to);
        }
        if(explicit.size)destinations.set(clip.id,explicit);
      }
      if(destinations.size>1&&new Set([...destinations.values()].flatMap(s=>[...s])).size>1){
        const conflicts=group.clips.filter(c=>destinations.has(c.id));
        add('ACTIVITY_DESTINATION',conflicts.map(label).join('、')+' 可能同时跳到不同场景。请统一去向，或仅保留一条轨道分流，其他设为继续播放。',conflicts[0].id);
      }
    }
    const outputs=getNodeOutputs(node), edges=graph.edges.filter(e=>e.source===id);
    const hasWaiting=interactions.some(c=>{
      const a=c.activity;
      if(!a)return false;
      if(('cancel' in a && a.cancel?.resume) || (a.version===2 && a.timeout?.resume)) return false;
      if(!a.exits.some(r=>r.resume))return true;
      if(a.version===1 && a.targets.length===1) {
        const t=a.targets[0];
        return t.kind==='select' && !t.disabled && !t.when && (t.required || (a.minimum??0)>0) &&
          t.options?.filter(o=>!o.disabled).every(o=>a.exits.some(r=>r.when?.field===t.id && r.when?.equals===o.id && !r.resume));
      }
      if(a.version===2 && a.kind==='native' && 'any' in a.completion)
        return a.targets.filter(t=>!t.disabled).every(t=>a.exits.some(r=>r.when?.field===t.id&&!r.resume));
      return false;
    });
    for(const output of outputs) {
      const matches=edges.filter(e=>e.sourceHandle===output.id);
      if(output.kind==='default' && hasWaiting && !matches.length) continue;
      if(matches.length!==1 || !nodes.has(matches[0].target)) add('OUTPUT',output.kind==='default'?'请选择片尾默认去向，或设置暂停等待的选项。':`“${output.label}”请选择结果场景。`,output.clipId);
    }
    for(const edge of edges) if(!outputs.some(o=>o.id===edge.sourceHandle)) add('STALE_OUTPUT','存在已失效的故事出口连线，请检查场景资料。');
    if(node.type==='scene' && !clips.some(c=>c.type==='video'||c.type==='image') && !interactions.length) add('EMPTY_SCENE','请添加画面素材或互动。');
  }
  // Warn only when a reachable scene has no graph path to an ending.
  const canEnd=new Set(graph.nodes.filter(n=>n.type==='end').map(n=>n.id));
  let changed=true;
  while(changed) { changed=false; for(const edge of graph.edges) if(canEnd.has(edge.target)&&!canEnd.has(edge.source)){canEnd.add(edge.source);changed=true;} }
  for(const id of reachable) if(!canEnd.has(id)) issues.push({code:'NO_END_PATH',message:`${nodes.get(id)?.data.title || '场景'}：没有通往结局的路径，请检查循环是否可退出。`,nodeId:id,severity:'warning'});
  return issues;
}
