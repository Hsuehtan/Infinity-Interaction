import {normalizeInteractions} from '../../shared/normalize-interactions';
import { describe, expect, it } from 'vitest';
import { createRuntime, buildRuntimeCoreBrowserScript } from '../../shared/runtimeCore.mjs';
import { runInNewContext } from 'node:vm';
const definition={id:'love',name:'好感度',description:'',min:0,max:100,initial:10,target:20};
const system={version:1,definitions:[definition],components:[]};
const clip={id:'qte',type:'button',mode:'qte',label:'点击',startTime:0,duration:2,enabled:true,achievementActions:{success:[{achievementId:'love',formula:'2X+1'}],timeout:[{achievementId:'love',formula:'X-5'}]}};
const graph=normalizeInteractions({nodes:[{id:'start',type:'start',data:{timeline:{tracks:[{id:'i',type:'interaction',clips:[clip]}]}}},{id:'next',type:'scene',data:{}}],edges:[{source:'start',sourceHandle:'button:qte:click',target:'next'},{source:'start',sourceHandle:'button:qte:timeout',target:'next'},{source:'next',sourceHandle:'node:default',target:'start'}]} as any);
describe('achievement values in the shared player',()=>{
  it('settles success before navigating, persists across scenes and resets on restart',()=>{
    const runtime=createRuntime(graph,{achievementSystem:system});runtime.start();
    const result=runtime.dispatch({type:'temporal.input',action:'tap',time:0,attempt:1,eventId:'success',targetId:'click',nodeId:'start',visit:1,clipId:'qte'});
    expect(result.currentNodeId).toBe('next');expect(result.achievements.values.love).toBe(21);expect(result.achievements.achieved.love).toBe(true);
    runtime.dispatch({type:'continue'});expect(runtime.dispatch({type:'temporal.input',action:'tap',time:0,attempt:1,eventId:'success',targetId:'click',nodeId:'start',visit:1,clipId:'qte'}).achievements.values.love).toBe(21);
    expect(runtime.dispatch({type:'temporal.input',action:'tap',time:0,attempt:1,eventId:'success',targetId:'click',nodeId:'start',visit:3,clipId:'qte'}).achievements.values.love).toBe(43);
    expect(runtime.dispatch({type:'restart'}).achievements.values.love).toBe(10);
  });
  it('settles automatic timeout identically to the explicit timeout event',()=>{
    const runtime=createRuntime(graph,{achievementSystem:system});runtime.start();
    const result=runtime.dispatch({type:'timeline.time.update',nodeId:'start',visit:1,time:2});expect(result.achievements.values.love).toBe(5);expect(result.currentNodeId).toBe('next');
    expect(runtime.dispatch({type:'temporal.input',action:'tick',time:2,attempt:1,eventId:'timeout',nodeId:'start',visit:1,clipId:'qte'}).achievements.values.love).toBe(5);
  });
  it('embeds the same arithmetic and settlement in the browser bundle',()=>{
    const context={window:{} as any};runInNewContext(buildRuntimeCoreBrowserScript(),context);
    const runtime=context.window.OpenFMVRuntimeCore.createRuntime(graph,{achievementSystem:system});runtime.start();
    expect(runtime.dispatch({type:'temporal.input',action:'tap',time:0,attempt:1,eventId:'success',targetId:'click',clipId:'qte',nodeId:'start',visit:1}).achievements.values.love).toBe(21);
  });
});
