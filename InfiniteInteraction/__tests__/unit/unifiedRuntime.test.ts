import { runInNewContext } from 'node:vm';
import { describe,it,expect } from 'vitest';
import {normalizeInteractions} from '../../shared/normalize-interactions';
import {createRuntime, buildRuntimeCoreBrowserScript} from '../../shared/runtimeCore.mjs';

const context={window:{} as any};
runInNewContext(buildRuntimeCoreBrowserScript(),context);
const achievementSystem={version:1,definitions:[{id:'score',name:'积分',description:'',min:0,max:100,initial:10,target:20}],components:[]};
const effects=(formula:string)=>[{achievementId:'score',formula}];
function gallery(timed:boolean,keyboard=false){
  const clips=['a','b'].slice(0,keyboard?1:2).map((id,i)=>({
    id,label:id,type:'button',enabled:true,startTime:0,duration:3,rect:{x:.5*i,y:.4,width:.4,height:.1},
    ...(keyboard?{mode:'qte',template:'rapid_click',qte:{input:'space',keyLabel:'K',clickCount:3}}:{choiceGroupId:'choice-48',template:'choice'}),
    pauseOnShow:!timed,achievementActions:{success:effects(i?'X+5':'2X'),timeout:[]},
  }));
  const graph=normalizeInteractions({nodes:[{type:'start',id:'s',data:{timeline:{tracks:[{id:'i',type:'interaction',clips}]}}},...clips.map(c=>({type:'scene',id:c.id,data:{}}))],
    edges:clips.flatMap(c=>[{source:'s',sourceHandle:'button:'+c.id+':click',target:c.id},{source:c.id,sourceHandle:'node:default',target:'s'}])} as any);
  if(!keyboard) (graph.nodes[0].data.timeline!.tracks[0].clips[0] as any).activity.effects=effects('X+1');
  return graph;
}
for (const [name,factory] of [['online',createRuntime],['offline',context.window.OpenFMVRuntimeCore.createRuntime]] as const){
 describe(name+' modern runtime',()=>{
  for(const timed of [false,true]){
    it('re-enters a '+(timed?'playing':'paused')+' choice directly and applies only selected effects after shared scoring',()=>{
      const runtime=factory(gallery(timed),{achievementSystem});
      runtime.start();
      const choose=(id:string,visit:number)=>runtime.dispatch({nodeId:'s',clipId:'choice-48',eventId:id,visit,attempt:1,...(timed?{type:'temporal.input',time:0,action:'tap',targetId:id}:{type:'activity.action',action:'set',targetId:'choice',value:id})});
      const first=choose('a',1);
      expect(first.currentNodeId).toBe('a');expect(first.achievements.values.score).toBe(22);
      const revisit=runtime.dispatch({type:'continue'});
      expect(revisit.activity.review).toBeFalsy();
      const second=choose('b',3);
      expect(second.currentNodeId).toBe('b');expect(second.achievements.values.score).toBe(28);
    });
  }
  it('commits only one branch and score for a simultaneous timed choice',()=>{
    const runtime=factory(gallery(true),{achievementSystem});
    runtime.start();
    const result=runtime.dispatch({type:'temporal.input',time:.1,action:'tap',clipId:'choice-48',nodeId:'s',visit:1,attempt:1,eventId:'both',
      inputs:['a','b'].map(targetId=>({targetId,action:'tap',pointer:targetId}))});
    expect(result.currentNodeId).toBe('a');
    expect(result.achievements.values.score).toBe(22);
    expect(Object.values(result.records)).toEqual([{count:1,values:{a:true}}]);
  });
  it('honours selected key, tap count, repeated and stale inputs',()=>{
    const runtime=factory(gallery(true,true),{achievementSystem});runtime.start();
    const tap=(eventId:string,key='KeyK',repeat=false)=>runtime.dispatch({type:'temporal.input',time:0,action:'tap',targetId:'click',clipId:'a',nodeId:'s',visit:1,attempt:1,eventId,key,repeat});
    tap('other','KeyA');tap('auto','KeyK',true);tap('first');tap('first');
    expect(tap('second').currentNodeId).toBe('s');
    const result=tap('third');expect(result.currentNodeId).toBe('a');expect(result.achievements.values.score).toBe(20);
  });
 });
}

import {upgradeCheckpoint,validateCheckpoint,captureCheckpoint} from '../../shared/checkpoints';
import {initialCheckpoints} from '../../shared/checkpoint-policy';
import type {PlaybackSnapshot} from '../../shared/publishing';
import {compileRuntimeGraph,createRuntime as startProgram} from '../../app/_utils/graphRuntime';
import {normalizeDocument} from '../../shared/normalize-interactions';

it('upgrades authenticated old choice flags, origin, and records without replaying scores or guessing ambiguous answers',()=>{
 const original:PlaybackSnapshot={schemaVersion:4,title:'test',language:'zh-CN',ratio:'16:9',
   achievements:{...achievementSystem,version:1},checkpoints:{...initialCheckpoints,enabled:true},
   graph:{nodes:[{id:'s',type:'start',data:{timeline:{duration:3,tracks:[{id:'i',type:'interaction',clips:['a','b'].map((id,i)=>({
     id,label:id,type:'button',choiceGroupId:'group',pauseOnShow:true,startTime:1,duration:2,enabled:true,rect:{x:i*.5,y:0,width:.4,height:.1},
     achievementActions:{success:effects('X+1'),timeout:[]}
   }))}]}}},...['a','b'].map(id=>({id,type:'scene',data:{}}))],
   edges:['a','b'].map(id=>({source:'s',sourceHandle:'button:'+id+':click',target:id}))} as any};
 const {graph,checkpoints:policy}=normalizeDocument(original);
 const program=compileRuntimeGraph(graph,{achievementSystem:original.achievements});
 const p={format:1,kind:'transition',origin:{nodeId:'s',clipId:'b'},timelineTime:0,history:['s','b'],currentNodeId:'b',
   passed:{},records:{},achievements:{values:{score:11},achieved:{},settled:{'1:group':true}}};
 expect(()=>validateCheckpoint(program,policy!,p)).toThrow();
 const restored=upgradeCheckpoint(original,program,policy!,p);
 expect(restored.passed).toEqual({'1:group':true});
 expect(restored.achievements?.settled).toEqual({'activity:1:group':true});
 expect(restored.origin?.clipId).toBe('group');
 expect(Object.values(restored.records)).toEqual([{count:1,values:{choice:'b'}}]);
 expect(p.passed).toEqual({});
 const runtime=createRuntime(graph,{achievementSystem:original.achievements,checkpoint:restored});
 expect(runtime.start().achievements.values.score).toBe(11);
 const r=startProgram(graph,{achievementSystem:original.achievements});
 r.start();
 const before=r.dispatch({type:'timeline.time.update',time:1});
 const after=r.dispatch({type:'activity.action',action:'set',visit:1,attempt:1,nodeId:'s',clipId:'group',targetId:'choice',eventId:'go',value:'b'});
 expect(captureCheckpoint(program,policy!,after,before)?.point).toEqual(restored);
 program.graph.edges[0].target='b';
 expect(()=>upgradeCheckpoint(original,program,policy!,p)).toThrow();
});
