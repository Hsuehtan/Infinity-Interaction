import {describe,it,expect} from 'vitest';
import {makeActivity} from '../../app/_features/node-timeline/activity-factory';
import {nativeOperations} from '../../app/_features/project-session/cloud-save-controller';
import {blankDocument, type CloudProject} from '../../app/infinite/model';
import {inspectPreview,trialGraph} from '../../app/infinite/preview-scope';
import {getNodeOutputs, pruneEdgesForNodeOutputs, upsertTimelineOutputEdge} from '../../app/_utils/timelineOutputEdges';
import {ensureGraphData} from '../../app/_utils/projectPersistence';
import {filterEdgesForNodes} from '../../app/_utils/graphRules';
import {createRuntime} from '../../app/_utils/graphRuntime';
import {validateProject} from '../../shared/validate-project';

function sample():CloudProject{
  return {...blankDocument('画展'),id:'exhibit',canRedo:false,canUndo:false,revision:7,createdAt:'',updatedAt:'',assets:[],
    graph:{nodes:[
      {id:'one',type:'start',position:{x:0,y:0},data:{type:'start',title:'开幕'}},
      {id:'two',type:'scene',position:{x:360,y:0},data:{type:'scene',title:'展厅'}},
      {id:'three',type:'end',position:{x:720,y:0},data:{type:'end',title:'离场'}},
    ],edges:[
      {id:'a',source:'one',sourceHandle:'node:default',target:'two'},
      {id:'b',source:'two',sourceHandle:'node:default',target:'three'},
    ]}};
}

describe('current scene tests and full-project checks',()=>{
  it('stops only when the trial actually reaches an unfinished destination',()=>{
    const project=sample();
    const before=structuredClone(project);
    const full=inspectPreview(project,project.graph);
    const local=inspectPreview(project,project.graph,'one');
    expect(full.blocking.map(issue=>issue.code)).toEqual(['EMPTY_SCENE']);
    expect(full.stops.size).toBe(0);
    expect(trialGraph(project.graph,full.stops)).toBe(project.graph);
    expect(local.blocking).toEqual([]);
    expect(local.stops.get('two')?.nodeId).toBe('two');
    const runtime=createRuntime(trialGraph(project.graph,local.stops),{entryNodeId:'one'});
    expect(runtime.start().currentNodeId).toBe('one');
    const next=runtime.dispatch({type:'continue'});
    expect(next.currentNode).toMatchObject({type:'end',id:'two',data:{title:'展厅'}});
    expect(runtime.dispatch({type:'restart'}).currentNodeId).toBe('one');
    expect(project).toEqual(before);
    expect(validateProject(project.graph,[])).toEqual(full.issues);
    expect(inspectPreview(project,project.graph,'two').blocking).toEqual(full.blocking);
  });
  it('preserves entry, timing and configuration errors while isolating missing downstream media',()=>{
    const project=sample();
    project.graph.nodes[1].data.timeline={version:2,duration:2,bookmarks:[],tracks:[{
      name:'画面',id:'m',type:'media',clips:[{type:'image',id:'image',startTime:0,duration:3,enabled:true,src:'/not-available',assetId:'absent'}]
    }]};
    const result=inspectPreview(project,project.graph,'one');
    expect(result.blocking.map(i=>i.code)).toContain('TIME');
    expect(result.stops.get('two')).toMatchObject({clipId:'image',code:'ASSET'});
    expect(inspectPreview(project,project.graph,'two').blocking.map(i=>i.code)).toContain('ASSET');
    expect(inspectPreview(project,project.graph,'missing').blocking[0].code).toBe('ENTRY');
  });
});

describe('return to the current scene',()=>{
  it('round-trips enabled, named outputs without disconnecting them on an unrelated trim',()=>{
    const project=sample();
    const {nodes}=project.graph;
    const clip=makeActivity('select',0,4);
    delete clip.activity!.exits[0].resume;
    nodes[0].data.timeline={version:2,duration:4,bookmarks:[],tracks:[{name:'选择',id:'t',type:'interaction',clips:[clip]}]};
    const handle=getNodeOutputs(nodes[0]).find(o=>o.kind==='activity')!.id;
    const first=upsertTimelineOutputEdge({source:'one',target:'one',sourceHandle:handle,targetHandle:null},project.graph.edges,nodes);
    expect(first.find(edge=>edge.sourceHandle===handle)?.target).toBe('one');
    const edges=upsertTimelineOutputEdge({source:'one',target:'one',sourceHandle:'node:default',targetHandle:null},first,nodes);
    expect(edges.filter(edge=>edge.source===edge.target)).toHaveLength(2);
    const before=structuredClone({nodes,edges});
    clip.duration=3;
    const after=ensureGraphData({nodes,edges});
    expect(after.edges).toEqual(before.edges);
    expect(pruneEdgesForNodeOutputs(nodes,after.edges)).toEqual(edges);
    expect(nativeOperations(before,after).map(o=>o.type)).toEqual(['timeline.replace']);
    clip.enabled=false;
    expect(filterEdgesForNodes(edges,nodes).some(edge=>edge.sourceHandle===handle)).toBe(false);
    expect(pruneEdgesForNodeOutputs(nodes,edges).some(edge=>edge.sourceHandle===handle)).toBe(false);
  });
});

