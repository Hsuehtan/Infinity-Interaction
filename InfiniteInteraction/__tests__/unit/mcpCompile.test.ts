import {randomUUID} from 'node:crypto';
import {describe,expect,it} from 'vitest';
import {blankDocument} from '../../app/infinite/model';
import {compileEdit} from '../../server/mcp/compile';

describe('MCP edit compiler',()=>{
  it('preserves option configuration by identity when reordered and rejects locked tracks',async()=>{
    const client={query:async()=>({rows:[]})},projectId=randomUUID();
    const options=[{optionId:'a',label:'A',rect:{x:0,y:0,width:0.3,height:0.1},targetSceneId:null},{optionId:'b',label:'B',rect:{x:0.5,y:0,width:0.3,height:0.1},targetSceneId:null}];
    const operation={type:'interaction.upsert',sceneId:'new:scene',interactionId:'choice',template:'choice',startTime:0,duration:2,options};
    const created=await compileEdit(client as never,projectId,blankDocument('fixture'),[{type:'scene.create',sceneId:'new:scene',kind:'start',title:'Start',position:{x:0,y:0}},operation]);
    operation.sceneId=created.idMap['new:scene'];
    created.preview.achievements={version:1,definitions:[{id:'score',name:'Score',description:'',min:0,max:10,initial:0,target:5}],components:[]};
    const track=created.preview.graph.nodes[0].data.timeline!.tracks.find(track=>track.type==='interaction')!;
    const original=track.clips[0];
    Object.assign(original,{style:{fillColor:'#123456'},achievementActions:{success:[{achievementId:'score',formula:'X+1'}],timeout:[]},hidden:true,relatedMediaClipId:'media',keyframes:[{id:'custom',property:'opacity',time:0,value:0.5,interpolation:'linear'}]});
    const changed=await compileEdit(client as never,projectId,created.preview,[{...operation,startTime:0.1,duration:1,options:[options[1],{...options[0],label:'Updated'}]}]);
    const clips=changed.preview.graph.nodes[0].data.timeline!.tracks.find(track=>track.type==='interaction')!.clips;
    expect(clips.find(c=>c.id==='a')).toMatchObject({...original,label:'Updated',startTime:0.1,duration:1});
    expect(clips.find(c=>c.id==='b')).not.toHaveProperty('achievementActions');
    const patched=await compileEdit(client as never,projectId,changed.preview,[{...operation,options:[{...options[0],style:{fillColor:null,textColor:'#abcdef'},achievementActions:{timeout:[{achievementId:'score',formula:'X-1'}]}},options[1]]}]);
    const patchedClip=patched.preview.graph.nodes[0].data.timeline!.tracks.flatMap(t=>t.clips).find(c=>c.id==='a');
    expect(patchedClip?.type==='button'&&patchedClip.style).not.toHaveProperty('fillColor');
    expect(patchedClip).toMatchObject({style:{textColor:'#abcdef'},achievementActions:{success:[{achievementId:'score',formula:'X+1'}],timeout:[{achievementId:'score',formula:'X-1'}]}});
    const cleared=await compileEdit(client as never,projectId,patched.preview,[{...operation,options:[{...options[0],style:null,achievementActions:{success:[]}},options[1]]}]);
    const clearedClip=cleared.preview.graph.nodes[0].data.timeline!.tracks.flatMap(t=>t.clips).find(c=>c.id==='a');
    expect(clearedClip).toMatchObject({achievementActions:{success:[],timeout:[{achievementId:'score',formula:'X-1'}]}});
    expect(clearedClip).not.toHaveProperty('style');
    Object.assign(original,{keyframes:[{id:'late',property:'opacity',time:1.5,value:0.5,interpolation:'linear'}]});
    await expect(compileEdit(client as never,projectId,created.preview,[{...operation,duration:1}])).rejects.toMatchObject({code:'UNSUPPORTED_EDIT'});
    track.locked=true;
    await expect(compileEdit(client as never,projectId,created.preview,[{type:'interaction.remove',sceneId:operation.sceneId,interactionId:'choice'}])).rejects.toMatchObject({code:'TRACK_LOCKED'});
    await expect(compileEdit(client as never,projectId,created.preview,[operation])).rejects.toMatchObject({code:'TRACK_LOCKED'});
  });
  it('preserves QTE input and click count when omitted during updates',async()=>{
    const client={query:async()=>({rows:[]})},projectId=randomUUID();
    const operation={type:'interaction.upsert',sceneId:'new:scene',interactionId:'qte',template:'rapid_click',startTime:0,duration:2,label:'Click',rect:{x:0,y:0,width:0.5,height:0.2},clickCount:3,successTargetSceneId:null,timeoutTargetSceneId:null};
    const created=await compileEdit(client as never,projectId,blankDocument('fixture'),[{type:'scene.create',sceneId:'new:scene',kind:'start',title:'Start',position:{x:0,y:0}},operation]);
    const changed=await compileEdit(client as never,projectId,created.preview,[{...operation,sceneId:created.idMap['new:scene'],clickCount:undefined,label:'Updated'}]);
    expect(changed.preview.graph.nodes[0].data.timeline!.tracks.flatMap(t=>t.clips).find(c=>c.id==='qte')).toMatchObject({label:'Updated',qte:{clickCount:3,input:'click'}});
  });
  it('uses one new-id map for a generated video and interactions created by the same proposal',async()=>{
    const projectId=randomUUID(),assetId=randomUUID(),jobId=randomUUID();
    const asset={id:assetId,type:'video',name:'generated.mp4',metadata:{duration:4,hasAudio:true},status:'ready',archived_at:null};
    const client={query:async(sql:string)=>sql.includes('FROM generation_jobs')?{rows:[{result_asset_id:assetId,status:'succeeded'}]}:{rows:[asset]}};
    const result=await compileEdit(client as never,projectId,blankDocument('fixture'),[
      {type:'scene.create',sceneId:'new:scene',kind:'start',title:'入口',position:{x:0,y:0}},
      {type:'generated_video.insert',sceneId:'new:scene',jobId,clipId:'new:clip',startTime:0},
      {type:'interaction.upsert',sceneId:'new:scene',interactionId:'new:choice',template:'choice',startTime:0.1,duration:1,
        relatedMediaClipId:'new:clip',options:[
          {optionId:'new:enter',label:'进入',rect:{x:0.1,y:0.7,width:0.3,height:0.1},targetSceneId:null},
          {optionId:'new:leave',label:'离开',rect:{x:0.6,y:0.7,width:0.3,height:0.1},targetSceneId:null},
        ]},
    ]);
    const scene=result.preview.graph.nodes.find(node=>node.id===result.idMap['new:scene']);
    const clip=scene?.data.timeline?.tracks.flatMap(track=>track.clips).find(item=>item.id===result.idMap['new:clip']);
    const choices=scene?.data.timeline?.tracks.flatMap(track=>track.clips).filter(item=>item.type==='button');
    expect(scene).toBeDefined();
    expect(clip).toMatchObject({id:result.idMap['new:clip'],type:'video',assetId,duration:4});
    expect(choices).toHaveLength(2);
    expect(choices?.every(item=>item.type==='button'&&item.relatedMediaClipId===result.idMap['new:clip'])).toBe(true);
    expect(choices?.some(item=>item.type==='button'&&item.relatedMediaClipId==='new:clip')).toBe(false);
    expect(result.operations.some(operation=>operation.type==='scene.create'&&operation.id===result.idMap['new:scene'])).toBe(true);
  });
});
