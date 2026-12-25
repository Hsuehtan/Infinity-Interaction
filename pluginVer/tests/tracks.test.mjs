import {test} from 'node:test';
import assert from 'node:assert/strict';
import {trackIssues,subtitleRows} from '../core/tracks.mjs';
import {validateSvg} from '../launcher/svg.mjs';
import {holdTrack,hudTrack,achievements} from '../examples/p1-tracks.mjs';
import {compileRuntimeGraph,createRuntimeState,dispatchRuntimeEvent} from '../ui/shared/runtimeCore.mjs';

const cue={id:'cue',type:'subtitle',text:'第一句',startTime:4,duration:4,mediaClipId:'media'};
const sub={id:'captions',type:'subtitle',clips:[cue]};
const media={id:'media',type:'video',startTime:1,sourceStart:5,duration:2,playbackRate:2};
const timeline={duration:6,tracks:[{type:'media',clips:[media]},sub]};
const scene=(id,tracks)=>({id,type:'scene',data:{timeline:{duration:6,tracks}}});
test('字幕跟随源入点、倍速、片段位置、尾裁剪、定格和隐藏状态',()=>{
  const bounds=t=>subtitleRows(t).map(r=>[r.from,r.to]);
  assert.deepEqual(bounds(timeline),[[1,2.5]]);
  const change=patch=>bounds({...timeline,tracks:[{type:'media',clips:[{...media,...patch}]},sub]});
  assert.deepEqual(change({playbackRate:1,startTime:3}),[[3,5]]);
  assert.deepEqual(change({freezeFrameTime:7}),[[1,3]]);
  assert.deepEqual(change({freezeFrameTime:8}),[]);
  assert.deepEqual(change({hidden:true}),[]);
  assert.deepEqual(bounds({...timeline,tracks:[{...sub,clips:[{...cue,mediaClipId:undefined}]}]}),[[4,6]]);
});
test('成就、计分、字幕引用及类型校验',()=>{
  const valid={achievements:achievements(),graph:{nodes:[scene('A',[...timeline.tracks,hudTrack('A',4),holdTrack(1)])]}};
  assert.deepEqual(trackIssues(valid),[]);
  for(const edit of [
    p=>p.achievements.definitions.splice(0),
    p=>p.achievements.definitions[0].target=4,
    p=>p.graph.nodes[0].data.timeline.tracks[3].clips[0].activity.effects[0].formula='x()',
    p=>p.graph.nodes[0].data.timeline.tracks[1].clips[0].text='  ',
    p=>p.graph.nodes[0].data.timeline.tracks[1].clips[0].mediaClipId='ghost',
    p=>p.graph.nodes[0].data.timeline.tracks[2].clips[0].componentId='ghost',
  ]){
    const bad=structuredClone(valid);edit(bad);assert.ok(trackIssues(bad).length,edit.toString());
  }
});
test('SVG 允许静态背景，拒绝引用外部图像和主动内容',()=>{
  const xml=inner=>Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">'+inner+'</svg>');
  assert.equal(validateSvg(xml('<circle r="5"/>')).metadata.width,24);
  for(const s of ['<image href="https://example.com/x"/>','<script/>','<rect onload="x"/>','<use href="#x"/>'])assert.throws(()=>validateSvg(xml(s)));
});
const branch=(source,clip,exit,target)=>({source,sourceHandle:'activity:'+clip+':'+exit,target});
const web={type:'interaction',clips:[{id:'check',type:'button',enabled:true,startTime:0,duration:4,activity:{
  version:2,kind:'component',manifest:{sdkMajor:2,resources:{},outputs:{},exits:['match','no']},digest:'a'.repeat(64),
  record:'checknumber',mode:'paused',effectExit:'match',effects:[{achievementId:'progress',formula:'X+1'}],
  exits:[{id:'match',name:'匹配'},{id:'no',name:'无法确认'}]
}}]};
const program=compileRuntimeGraph({nodes:[scene('B',[web]),scene('C',[holdTrack(0)]),scene('D',[hudTrack('D',4)]),scene('E',[hudTrack('E',4)])],
  edges:[branch('B','check','match','C'),branch('B','check','no','E'),branch('C','switch-hold','ok','D'),branch('C','switch-hold','timeout','E')]},{achievementSystem:achievements()});
test('SDK2 匹配才加分、长按达标与超时、重复提交及重开',()=>{
  const start=createRuntimeState(program);
  const step=(s,e)=>dispatchRuntimeEvent(program,s,e);
  const submit=exit=>({type:'activity.action',action:'submit',nodeId:'B',clipId:'check',eventId:'s',visit:1,attempt:1,
    value:{digest:web.clips[0].activity.digest,channel:start.activity.component.channel,seq:1,exit,outputs:{}}});
  const no=step(start,submit('no'));
  assert.equal(no.currentNodeId,'E');assert.equal(no.achievements.values.progress,0);
  const yes=step(start,submit('match'));
  assert.equal(yes.currentNodeId,'C');assert.equal(yes.achievements.values.progress,1);
  assert.equal(step(yes,submit('match')).achievements.values.progress,1);
  const tick=time=>({type:'timeline.time.update',time});
  const timeout=step(yes,tick(4));
  assert.equal(timeout.currentNodeId,'E');assert.equal(timeout.achievements.values.progress,1);
  const hold={type:'temporal.input',nodeId:'C',clipId:'switch-hold',visit:2,attempt:1,eventId:'down',action:'down',targetId:'hold',time:.1};
  const pressing=step(yes,hold);
  const end=step(pressing,tick(1.2));
  assert.equal(end.currentNodeId,'D');assert.equal(end.achievements.values.progress,2);assert.ok(end.achievements.achieved.progress);
  assert.equal(step(end,{type:'restart'}).achievements.values.progress,0);
});
test('重新进入同幕按访问计分，本局里程碑不重复',()=>{
  for (const once of [false,true]){
    const track=holdTrack(0);
    if(once)track.clips[0].activity.milestone='firstSwitch';
    const p=compileRuntimeGraph({nodes:[scene('C',[track]),scene('E',[])],
      edges:[branch('C','switch-hold','ok','C'),branch('C','switch-hold','timeout','E')]},{achievementSystem:achievements()});
    let state=createRuntimeState(p);
    for(const visit of [1,2]){
      const hold={type:'temporal.input',nodeId:'C',clipId:'switch-hold',visit,attempt:1,eventId:'down',action:'down',targetId:'hold',time:.1};
      state=dispatchRuntimeEvent(p,state,hold);
      state=dispatchRuntimeEvent(p,state,{type:'timeline.time.update',time:1.2});
      assert.equal(state.history.length,visit+1);
      assert.equal(state.achievements.values.progress,once?1:visit);
    }
  }
});

test('场景末尾的独立字幕延长可播放区间，隐藏或绑定稿件不延长',async()=>{
  const {getTimelineDuration}=await import('../ui/shared/runtimeCore.mjs');
  const t={type:'subtitle',clips:[{...cue,mediaClipId:undefined,startTime:3.5,duration:1.5}]};
  const n=scene('E',[t]);
  assert.equal(getTimelineDuration(n),5);
  t.hidden=true;
  assert.equal(getTimelineDuration(n),0);
  t.hidden=false;t.clips[0].mediaClipId='removed';
  assert.equal(getTimelineDuration(n),0);
});
test('旧成功计分与重复计分必须报错，指向可执行字段',()=>{
  const t=holdTrack(0),c=t.clips[0];
  c.achievementActions={success:c.activity.effects,timeout:[]};
  for(const duplicate of [true,false]){
    if(!duplicate)delete c.activity.effects;
    assert.ok(trackIssues({achievements:achievements(),graph:{nodes:[scene('C',[t])]}}).some(i=>i.message.includes('activity.effects')));
  }
});
test('SDK 资源槽名后缀不影响素材引用',async()=>{
  const {assetUses}=await import('../core/references.mjs');
  for(const key of ['heroAssetId','heroAssetIds','assetId']){
    const t=structuredClone(web);
    t.clips[0].activity.resources={[key]:{assetId:'still'}};
    assert.equal(assetUses({graph:{nodes:[scene('B',[t])]}}).get('still')[0].nodeId,'B');
  }
});
