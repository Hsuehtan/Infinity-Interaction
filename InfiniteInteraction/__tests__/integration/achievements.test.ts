import {normalizeInteractions} from '../../shared/normalize-interactions';
import { randomUUID } from 'node:crypto';
import { afterAll,beforeAll,describe,expect,it } from 'vitest';
import { database } from '../../server/db';
import { provisionUser,type Actor } from '../../server/auth';
import { createProject,executeCommand,getProject } from '../../server/projects';
import { createUpload,receiveUpload,assetContent,updateAsset } from '../../server/assets';
import { processNextMedia } from '../../server/media-worker';
import { deleteMedia } from '../../server/storage';
import { exportProjectArchive } from '../../server/project-export';
import { commitProjectImport,previewProjectImport } from '../../server/project-import';
import {requestBuild} from '../../server/publishing/build-requests';
import {claimPublishBuild,runPublishBuild} from '../../server/publishing/worker';
import {publishedManifest} from '../../server/publishing/public-access';
import { freezeVersion,checkPublication } from '../../server/publishing/service';
import { createRuntime } from '../../shared/runtimeCore.mjs';
import { createInteractionTemplate } from '../fixtures/legacy-templates';
import type { AchievementComponent,AchievementDefinition } from '../../shared/achievements';
import type { Operation,CloudProject } from '../../app/infinite/model';
let owner:Actor,other:Actor,project:CloudProject,svgId:string;
const ids:string[]=[];
const definition:AchievementDefinition={id:'love',name:'好感度',description:'在选择中变化',min:-10,max:100,initial:10,target:20};
let component:AchievementComponent;
async function run(ops:Operation[],action:'edit'|'undo'|'redo'='edit',commandId=randomUUID()){
  const input={commandId,baseRevision:project.revision,action,operations:ops};const result=await executeCommand(owner,project.id,input);project={...result,assets:project.assets};return {input,result};
}
beforeAll(async()=>{
  owner=await provisionUser(`achievement-${randomUUID()}`,`Password-${randomUUID()}`);other=await provisionUser(`achievement-${randomUUID()}`,`Password-${randomUUID()}`);
  project=await createProject(owner,'成就链路测试');ids.push(project.id);
  const bytes=new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 180"><rect width="400" height="180" rx="20" style="fill:#202530"/></svg>');svgId=randomUUID();
  await createUpload(owner,project.id,{id:svgId,name:'背景板.svg',mime:'image/svg+xml',size:bytes.length});
  await receiveUpload(owner,project.id,svgId,new Request('http://localhost/upload',{method:'PUT',body:bytes}));await processNextMedia();
  project=await getProject(owner,project.id);
  component={id:'dashboard',name:'组合面板',width:400,height:180,layers:[{id:'bg',name:'背景',type:'svg',assetId:svgId,x:0,y:0,width:400,height:180,rotation:0,opacity:1,visible:true},{id:'progress',name:'好感度',type:'progress',achievementId:'love',style:'bar',x:20,y:60,width:360,height:24,rotation:0,opacity:1,visible:true,color:'#ff914d',background:'#30343b',borderColor:'#ffffff',borderWidth:0,showValue:true,segments:10}]};
});
afterAll(async()=>{
  for(const id of ids){
    const assets=(await database().query('SELECT storage_key FROM assets WHERE project_id=$1',[id])).rows;await Promise.all(assets.map(a=>deleteMedia(a.storage_key)));
    await database().query('DELETE FROM publish_build_commands WHERE project_id=$1',[id]);
    await database().query('DELETE FROM publish_builds WHERE version_id IN (SELECT id FROM published_versions WHERE project_id=$1)',[id]);
    await database().query('DELETE FROM published_version_assets WHERE version_id IN (SELECT id FROM published_versions WHERE project_id=$1)',[id]);await database().query('DELETE FROM published_versions WHERE project_id=$1',[id]);
    await database().query('DELETE FROM asset_commands WHERE project_id=$1',[id]);await database().query('DELETE FROM commands WHERE project_id=$1',[id]);await database().query('DELETE FROM project_imports WHERE project_id=$1',[id]);await database().query('DELETE FROM assets WHERE project_id=$1',[id]);await database().query('DELETE FROM projects WHERE id=$1',[id]);
  }
  for(const actor of [owner,other].filter(Boolean))await database().query('DELETE FROM users WHERE id=$1',[actor.id]);await database().end();
});
describe('achievement definitions, vector components and publication',()=>{
  it('stores verified vector bytes with image isolation headers',async()=>{
    const asset=project.assets.find(a=>a.id===svgId)!;expect(asset.metadata).toMatchObject({mime:'image/svg+xml',width:400,height:180,svgProfile:1});
    const response=await assetContent(owner,project.id,svgId,null);expect(response.headers.get('Content-Security-Policy')).toContain('sandbox');expect(await response.text()).toContain('fill="#202530"');
  });
  it('saves definitions and components with revision, permission and undo guarantees',async()=>{
    const {input,result}=await run([{type:'achievement.upsert',definition},{type:'achievement-component.upsert',component}]);
    expect(await executeCommand(owner,project.id,input)).toEqual(result);
    await expect(executeCommand(other,project.id,{...input,commandId:randomUUID()})).rejects.toMatchObject({code:'PROJECT_NOT_FOUND'});
    await expect(executeCommand(owner,project.id,{...input,commandId:randomUUID()})).rejects.toMatchObject({code:'REVISION_CONFLICT'});
    await run([],'undo');expect(project.achievements).toBeUndefined();await run([],'redo');expect(project.achievements?.components[0].id).toBe('dashboard');
    await expect(run([{type:'achievement.remove',id:'love'}])).rejects.toMatchObject({code:'ACHIEVEMENT_IN_USE'});
    await expect(updateAsset(owner,project.id,svgId,{commandId:randomUUID(),action:'archive'})).rejects.toMatchObject({code:'ASSET_IN_USE'});
  });
  it('does not report a valid unmounted component SVG as missing during publication checks',async()=>{
    const check=await checkPublication(owner,project.id);
    expect(check.issues.filter(issue=>issue.code==='ACHIEVEMENT_ASSET')).toEqual([]);
  });
  it('rejects invalid formulas and cross-project vector references',async()=>{
    const foreign=await createProject(owner,'隔离项目');ids.push(foreign.id);
    await expect(executeCommand(owner,foreign.id,{commandId:randomUUID(),baseRevision:0,action:'edit',operations:[{type:'achievement.upsert',definition},{type:'achievement-component.upsert',component}]})).rejects.toMatchObject({code:'SVG_UNAVAILABLE'});
    await expect(run([{type:'achievement.upsert',definition:{...definition,max:-20}}])).rejects.toMatchObject({code:'INVALID_COMMAND'});
  });
  it('keeps component instances separate and freezes the complete playable configuration',async()=>{
    const choices=createInteractionTemplate('choice',0,3);choices[0].style={fillColor:'#112233',fillOpacity:0.4,fontSize:20,fontWeight:700,textAlign:'left',lineHeight:1.4,textWrap:'wrap',cueFontSize:11,counterFontSize:12,counterColor:'#abcdef',countdownColor:'#aabbcc',countdownTrackColor:'#ffffff33'};choices[0].achievementActions={success:[{achievementId:'love',formula:'2X+1'}],timeout:[]};
    const modern=normalizeInteractions({nodes:[{id:'start',data:{timeline:{tracks:[{type:'interaction',clips:choices}]}}}],edges:[]} as any).nodes[0].data.timeline.tracks[0].clips[0];
    const overlay={id:'hud',type:'achievement',componentId:'dashboard',name:'成就面板',enabled:true,startTime:0,duration:3,rect:{x:0.05,y:0.05,width:0.5,height:0.3}};
    await run([{type:'scene.create',id:'start',kind:'start',title:'开始',position:{x:0,y:0}},{type:'scene.create',id:'end',kind:'end',title:'结局',position:{x:400,y:0}},
      {type:'timeline.replace',id:'start',timeline:{version:2,duration:3,bookmarks:[],tracks:[{id:'interaction',name:'选择',type:'interaction',clips:[modern]},{id:'hud-track',name:'面板',type:'achievement',clips:[overlay]}]}},
      ...choices.map(c=>({type:'edge.connect' as const,id:randomUUID(),source:'start',sourceHandle:`activity:${modern.id}:${c.id}`,target:'end'}))]);
    expect((await checkPublication(owner,project.id)).issues.filter(i=>i.severity==='error')).toEqual([]);
    const version=await freezeVersion(owner,project.id,{commandId:randomUUID(),sourceRevision:project.revision});
    await requestBuild(owner,project.id,version.id,{commandId:randomUUID(),baseGeneration:0,shareScope:'unlisted'});
    const lease=await claimPublishBuild(version.id);expect(lease).toBeTruthy();expect(await runPublishBuild(lease!)).toBe(true);
    expect((await publishedManifest(version.id)).snapshot.schemaVersion).toBe(4);
    const frozen=(await database().query('SELECT snapshot FROM published_versions WHERE id=$1',[version.id])).rows[0].snapshot;
    expect(frozen.graph.nodes[0].data.timeline.tracks[0].clips[0].activity.targets[0].options[0].style.normal).toMatchObject({fontSize:20,textWrap:'wrap',counterColor:'#abcdef',countdownTrackColor:'#ffffff33'});
    expect(frozen.schemaVersion).toBe(4);expect(frozen.achievements.assetUrls[svgId]).toContain(`/api/published/${version.id}/assets/`);
    const runtime=createRuntime(frozen.graph,{achievementSystem:frozen.achievements});runtime.start();
    expect(runtime.dispatch({type:'activity.action',action:'set',clipId:modern.id,targetId:'choice',value:choices[0].id,eventId:'choose',visit:1,attempt:1,nodeId:'start'}).achievements.values.love).toBe(21);
    await run([{type:'achievement-component.upsert',component:{...component,name:'新版面板'}}]);
    expect((await database().query('SELECT snapshot FROM published_versions WHERE id=$1',[version.id])).rows[0].snapshot.achievements.components[0].name).toBe('组合面板');
    await expect(run([{type:'achievement-component.remove',id:'dashboard'}])).rejects.toMatchObject({code:'ACHIEVEMENT_IN_USE'});
  });
  it('round-trips SVG, multi-layer bindings and action formulas through project export/import',async()=>{
    const archive=await exportProjectArchive(owner,project.id);expect(previewProjectImport(archive,'成就.zip').canImport).toBe(true);
    const imported=await commitProjectImport(owner,archive,'成就.zip',randomUUID());ids.push(imported.id);
    const svg=imported.assets.find(a=>a.metadata?.mime==='image/svg+xml')!;
    expect(svg).toBeTruthy();expect(imported.achievements?.components[0].layers[0]).toMatchObject({assetId:svg.id});
    expect(imported.graph.nodes[0].data.timeline?.tracks[0].clips[0]).toMatchObject({activity:{targets:[{options:expect.arrayContaining([expect.objectContaining({style:expect.objectContaining({normal:expect.objectContaining({fontSize:20,textWrap:'wrap',counterColor:'#abcdef',countdownTrackColor:'#ffffff33'})}),effects:[{achievementId:'love',formula:'2X+1'}]})])}]}});
    expect((await checkPublication(owner,imported.id)).issues.filter(i=>i.severity==='error')).toEqual([]);
  });
});
