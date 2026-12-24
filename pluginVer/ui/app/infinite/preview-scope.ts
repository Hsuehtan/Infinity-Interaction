import type { OpenFMVGraph } from '../_types';
import type { CloudProject } from './model';
import {checkpointIssues} from '../../shared/checkpoint-policy';
import { reachableNodeIds, validateProject, type ProjectIssue } from '../../shared/validate-project';

// A local trial can reach an unfinished scene. Stop at that boundary before
// dispatching any of its media or interactions. Never substitute a publishing
// graph, a checkpoint graph, a malformed configuration or the entry scene.
const incomplete = new Set(['ASSET','EMPTY_SCENE','OUTPUT','INTERACTION_MEDIA_MISSING']);
export function inspectPreview(project:CloudProject,graph:OpenFMVGraph,entry?:string|null){
  const assets = project.assets.filter(asset => !asset.metadata?.missing && asset.path);
  const issues=validateProject(graph,assets,entry,project.achievements);
  if (!entry) issues.push(...checkpointIssues(graph, project.checkpoints));
  const reachable = reachableNodeIds(graph,entry);
  for (const node of graph.nodes) {
    if (!reachable.has(node.id)) continue;
    const clips = node.data.timeline?.tracks.filter(t => !t.hidden).flatMap(t => t.clips).filter(c => c.enabled && !c.hidden) ?? [];
    if (node.type !== 'scene' && !clips.some(c => c.type === 'image' || c.type === 'video' || c.type === 'button')) {
      issues.push({severity:'error', nodeId:node.id, code:'EMPTY_SCENE', message:node.data.title + '：请添加画面素材或互动。'});
    }
    for (const clip of clips) {
      if (clip.type !== 'video' && clip.type !== 'audio') continue;
      const duration = Number(assets.find(a => a.id === clip.assetId)?.metadata?.duration);
      const end = clip.freezeFrameTime ?? (clip.sourceStart ?? 0) + Math.max(
        clip.sourceDuration ?? 0, clip.duration * (clip.playbackRate ?? 1),
      );
      if (duration > 0 && end > duration + .001) {
        issues.push({severity:'error', nodeId:node.id, clipId:clip.id, code:'ASSET', message:node.data.title + '：源出点超出素材时长，请调整剪辑。'});
      }
    }
  }
  const stops=new Map<string,ProjectIssue>();
  const blocking=issues.filter(issue=>{
    if(issue.severity!=='error')return false;
    if(!entry||!issue.nodeId||issue.nodeId===entry||!incomplete.has(issue.code))return true;
    if(!stops.has(issue.nodeId))stops.set(issue.nodeId,issue);
    return false;
  });
  return {issues,stops,blocking};
}
export function trialGraph(graph:OpenFMVGraph,stops:Map<string,ProjectIssue>):OpenFMVGraph {
  if(!stops.size)return graph;
  return {
    ...graph,
    nodes:graph.nodes.map(node=>stops.has(node.id)?{
      ...node,type:'end',data:{type:'end',title:node.data.title},
    }:node),
    edges:graph.edges.filter(edge=>!stops.has(edge.source)),
  };
}
