import type { OpenFMVGraph } from '../_types';
import type { CloudProject } from './model';
import { validateProject, type ProjectIssue } from '../../shared/validate-project';

// A local trial can reach an unfinished scene. Stop at that boundary before
// dispatching any of its media or interactions. Never substitute a publishing
// graph, a checkpoint graph, a malformed configuration or the entry scene.
const incomplete = new Set(['ASSET','EMPTY_SCENE','OUTPUT','INTERACTION_MEDIA_MISSING']);
export function inspectPreview(project:CloudProject,graph:OpenFMVGraph,entry?:string|null){
  const issues=validateProject(graph,project.assets,entry,project.achievements);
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
