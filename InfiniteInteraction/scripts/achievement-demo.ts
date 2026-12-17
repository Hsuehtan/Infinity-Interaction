import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {database} from '../server/db';
import {provisionUser,type Actor} from '../server/auth';
import {createProject,executeCommand,getProject} from '../server/projects';
import {createUpload,receiveUpload} from '../server/assets';
import {processNextMedia} from '../server/media-worker';
import {requestBuild} from '../server/publishing/build-requests';
import {freezeVersion} from '../server/publishing/service';
import {processNextPublication} from '../server/publishing/worker';
import {makeActivity} from '../app/_features/node-timeline/activity-factory';
import {createLayer} from '../app/infinite/achievements/presets';
import type {AchievementDefinition,AchievementComponent,AchievementLayer} from '../shared/achievements';
import type {Operation} from '../app/infinite/model';
async function main(){
  const ui=process.argv.includes('--ui-test');let actor:Actor;
  if(ui){const username='achievement-ui-local-20261104';actor=(await database().query('SELECT id,username FROM users WHERE username=$1',[username])).rows[0]??await provisionUser(username,'Achievement-UI-local-2026!');}
  else {actor=(await database().query('SELECT u.id,u.username FROM users u JOIN projects p ON p.owner_id=u.id WHERE u.username NOT LIKE $1 GROUP BY u.id ORDER BY count(*) DESC LIMIT 1',['achievement-%'])).rows[0];if(!actor)throw new Error('请先建立本地创作者账号。');}
  const title=ui?'成就组件 · 自动页面验收':'成就系统示例 · 三项数值与 QTE';
  const prior=(await database().query('SELECT id FROM projects WHERE owner_id=$1 AND title=$2',[actor.id,title])).rows[0];
  if(prior){
    let stored=await getProject(actor,prior.id);
    if(!stored.graph.edges.some(e=>e.source==='qte'&&e.sourceHandle==='node:default'))stored=await executeCommand(actor,prior.id,{commandId:randomUUID(),baseRevision:stored.revision,action:'edit',operations:[{type:'edge.connect',id:randomUUID(),source:'qte',sourceHandle:'node:default',target:'end'}]});
    const version=await freezeVersion(actor,prior.id,{commandId:randomUUID(),sourceRevision:stored.revision});await requestBuild(actor,prior.id,version.id,{commandId:randomUUID(),baseGeneration:0,shareScope:'unlisted'});for(let i=0;i<10;i++){if((await database().query('SELECT status FROM published_versions WHERE id=$1',[version.id])).rows[0].status==='ready')break;await processNextPublication();}
    console.log(JSON.stringify({projectId:prior.id,url:`http://127.0.0.1:3100/?id=${prior.id}#achievements`,playUrl:`http://127.0.0.1:3100/p/${version.id}`,reused:true}));return;
  }
  let project=await createProject(actor,title);
  const upload=async(name:string,mime:string,bytes:Uint8Array)=>{const id=randomUUID();await createUpload(actor,project.id,{id,name,mime,size:bytes.length});await receiveUpload(actor,project.id,id,new Request('http://localhost/upload',{method:'PUT',body:bytes as BodyInit}));for(let i=0;i<20;i++){const row=(await database().query('SELECT status FROM assets WHERE id=$1',[id])).rows[0];if(row.status==='ready')return id;if(row.status==='failed')throw new Error('示例素材核验失败。');await processNextMedia();}throw new Error('素材核验超时。');};
  const svgId=await upload('成就背景板.svg','image/svg+xml',new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 360"><defs><linearGradient id="panel"><stop offset="0" stop-color="#202936"/><stop offset="1" stop-color="#111722"/></linearGradient></defs><rect x="1" y="1" width="598" height="358" rx="24" fill="url(#panel)" stroke="#6b503e" stroke-width="2"/><rect x="28" y="28" width="4" height="26" rx="2" fill="#ff914d"/></svg>'));
  const picture=await sharp({create:{width:1280,height:720,channels:3,background:'#162536'}}).composite([{input:Buffer.from('<svg width="1280" height="720"><rect x="700" y="130" width="400" height="500" rx="20" fill="#243b50"/><circle cx="960" cy="270" r="90" fill="#d29b66"/><rect y="580" width="1280" height="140" fill="#0b1521"/></svg>')}]).png().toBuffer();
  const imageId=await upload('本地示例场景.png','image/png',picture);
  const definitions:AchievementDefinition[]=[{id:'affection',name:'好感度',description:'帮助与选择产生变化',min:0,max:100,initial:20,target:50},{id:'intimacy',name:'亲密度',description:'成功配合 QTE 增加',min:0,max:100,initial:10,target:40},{id:'wealth',name:'财富值',description:'选择与 QTE 成败均会影响',min:0,max:1000,initial:250,target:500}];
  const header=createLayer('text');if(header.type==='text'){header.tokens=[{type:'text',text:'旅程状态'}];header.fontSize=24;header.x=48;header.y=24;header.width=500;}
  const layers:AchievementLayer[]=[{...createLayer('svg','',svgId),x:0,y:0,width:600,height:360},header];
  definitions.forEach((d,index)=>{const text=createLayer('text',d.id);layers.push({...text,x:28,y:76+index*84,width:index===2?390:544,height:32});const progress=createLayer('progress',d.id);if(progress.type==='progress')layers.push({...progress,x:index===2?448:28,y:index===2?230:112+index*84,width:index===2?116:544,height:index===2?104:20,style:index===0?'bar':index===1?'segments':'ring',color:index===0?'#ff914d':index===1?'#72b9dc':'#e8be63'});});
  const component:AchievementComponent={id:'journey-dashboard',name:'旅程状态 · 三项成就',width:600,height:360,layers};
  const choice=makeActivity('select',0,8), choices=[choice],qte=makeActivity('rapid',0,8);
  if(choice.activity?.version!==1||qte.activity?.version!==2||qte.activity.kind!=='native')throw Error();
  const options=choice.activity.targets[0].options!;
  choice.duration=8;
  Object.assign(options[0],{label:'伸出援手 · 好感度 2X+1',effects:[{achievementId:'affection',formula:'2X+1'},{achievementId:'intimacy',formula:'X+10'}]});
  Object.assign(options[1],{label:'保留物资 · 财富 +100',effects:[{achievementId:'wealth',formula:'X+100'}]});
  choice.activity.exits[0].resume=false;
  qte.id='team-qte';qte.duration=8;qte.activity.targets[0].clickCount=5;qte.activity.exits[0].resume=false;qte.activity.timeout.resume=false;
  qte.activity.effects=[{achievementId:'affection',formula:'X+20'},{achievementId:'intimacy',formula:'X+30'},{achievementId:'wealth',formula:'X+250'}];
  qte.achievementActions={success:[],timeout:[{achievementId:'affection',formula:'X-10'},{achievementId:'wealth',formula:'X-50'}]};
  const tl=(id:string,interactions:typeof choices)=>({version:2,duration:10,bookmarks:[],tracks:[{id:`${id}-media`,name:'场景',type:'media',clips:[{id:`${id}-image`,type:'image',src:`/api/projects/${project.id}/assets/${imageId}/content`,assetId:imageId,name:'示例场景',startTime:0,duration:10,enabled:true}]},{id:`${id}-hud`,name:'成就组件',type:'achievement',clips:[{id:`${id}-dashboard`,type:'achievement',componentId:component.id,name:component.name,startTime:0,duration:10,enabled:true,rect:{x:0.04,y:0.06,width:0.42,height:0.448}}]},{id:`${id}-interaction`,name:'互动',type:'interaction',clips:interactions}]});
  const operations:Operation[]=[...definitions.map(definition=>({type:'achievement.upsert' as const,definition})),{type:'achievement-component.upsert',component},...(['start','qte','end'] as const).map((id,index)=>({type:'scene.create' as const,id,kind:id==='start'?'start' as const:id==='end'?'end' as const:'scene' as const,title:['一次选择','合作挑战','旅程结局'][index],position:{x:index*420,y:0}})),...(['start','qte','end'] as const).map(id=>({type:'timeline.replace' as const,id,timeline:tl(id,id==='start'?choices:id==='qte'?[qte]:[])})),...choices.map(c=>({type:'edge.connect' as const,id:randomUUID(),source:'start',sourceHandle:`activity:${c.id}:done`,target:'qte'})),{type:'edge.connect',id:randomUUID(),source:'qte',sourceHandle:'node:default',target:'end'},...(['done','timeout'] as const).map(kind=>({type:'edge.connect' as const,id:randomUUID(),source:'qte',sourceHandle:`activity:${qte.id}:${kind}`,target:'end'}))];
  project=await executeCommand(actor,project.id,{commandId:randomUUID(),baseRevision:0,action:'edit',operations});const version=await freezeVersion(actor,project.id,{commandId:randomUUID(),sourceRevision:project.revision});await requestBuild(actor,project.id,version.id,{commandId:randomUUID(),baseGeneration:0,shareScope:'unlisted'});
  for(let i=0;i<10;i++){const row=(await database().query('SELECT status FROM published_versions WHERE id=$1',[version.id])).rows[0];if(row.status==='ready')break;await processNextPublication();}
  console.log(JSON.stringify({projectId:project.id,url:`http://127.0.0.1:3100/?id=${project.id}#achievements`,playUrl:`http://127.0.0.1:3100/p/${version.id}`,definitions:3,components:1}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>database().end());
