import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {database} from '../server/db';
import {type Actor} from '../server/auth';
import {createMcpToken,revokeMcpToken} from '../server/mcp/auth';
import {operatorActor} from '../server/operations';
import {saveModel,saveProvider} from '../server/models/generic/service';
import {presets} from '../shared/generic/presets';
import {processGenericIngest,processGenericSubmission} from '../server/models/generic/worker';
import {deleteMedia} from '../server/storage';

const port=3114,base=`http://127.0.0.1:${port}`,qaUsername='qa-20260916';
const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const response=(data:unknown)=>({status:200,headers:{},body:Buffer.from(JSON.stringify(data))});

async function waitForServer(logs:()=>string){
  for(let attempt=0;attempt<80;attempt++){await delay(250);try{if((await fetch(`${base}/api/health`)).ok)return;}catch{/* booting */}}
  throw new Error(`Next server did not become ready: ${logs().slice(-3000)}`);
}
async function stop(child:ReturnType<typeof spawn>){
  if(child.exitCode!==null)return;child.kill('SIGTERM');
  await Promise.race([new Promise(resolve=>child.once('exit',resolve)),delay(5000)]);
  if(child.exitCode===null)child.kill('SIGKILL');
}
async function main(){
  const {rows:[user]}=await database().query<Actor>('SELECT id,username FROM users WHERE username=$1',[qaUsername]);
  if(!user)throw new Error(`Acceptance account ${qaUsername} does not exist.`);
  const actor:Actor={id:user.id,username:user.username},admin=operatorActor(actor),suffix=randomUUID().slice(0,8);
  const providerId=randomUUID(),imageModelId=randomUUID(),videoModelId=randomUUID(),heartbeat=`mcp-v2-e2e-${suffix}`;
  const secret='synthetic-acceptance-secret',oldKeyring=process.env.MODEL_CREDENTIAL_KEYS_JSON,oldActive=process.env.MODEL_CREDENTIAL_ACTIVE_KEY,oldModelConfiguration=process.env.MODEL_CONFIGURATION_ENABLED;
  process.env.MODEL_CONFIGURATION_ENABLED='true';
  if(!oldKeyring){process.env.MODEL_CREDENTIAL_KEYS_JSON=JSON.stringify({acceptance:randomBytes(32).toString('base64')});process.env.MODEL_CREDENTIAL_ACTIVE_KEY='acceptance';}
  const providerConfig={name:`MCP V2 Acceptance Mock ${suffix}`,baseUrl:'https://mock-v2-acceptance.invalid',auth:{type:'header' as const,header:'x-acceptance-key'},headers:{},resultOrigins:['https://result.generic.test'],enabled:true};
  const imageDefinition=structuredClone(presets[0].definition),videoDefinition=structuredClone(presets[1].definition);
  imageDefinition.modes=imageDefinition.modes.filter(mode=>mode.id==='text');
  imageDefinition.protocol={version:1,execution:'sync',submit:{method:'POST',path:'generate/image',body:{model:{$ref:'model'},prompt:{$ref:'prompt'},resolution:{$ref:'params.resolution'}}},result:{path:'output.value',format:'url'}};
  videoDefinition.protocol={version:1,execution:'sync',submit:{method:'POST',path:'generate/video',body:{model:{$ref:'model'},prompt:{$ref:'prompt'},resolution:{$ref:'params.resolution'},duration:{$ref:'params.duration'},ratio:{$ref:'params.ratio'},media:{$media:{type:'image_url',role:{$ref:'item.role'},image_url:{url:{$ref:'item.dataUrl'}}}}}},result:{path:'output.value',format:'url'}};
  const token=await createMcpToken(actor,{name:`V2 workshop acceptance ${suffix}`,expiresInDays:1});
  await saveProvider(admin,{id:providerId,baseVersion:0,commandId:randomUUID(),config:providerConfig,credential:{action:'replace',value:secret}});
  await saveModel(admin,{id:imageModelId,baseVersion:0,commandId:randomUUID(),providerId,name:`Acceptance Image ${suffix}`,model:'acceptance-image',enabled:true,isDefault:false,definition:imageDefinition});
  await saveModel(admin,{id:videoModelId,baseVersion:0,commandId:randomUUID(),providerId,name:`Acceptance Video ${suffix}`,model:'acceptance-video',enabled:true,isDefault:false,definition:videoDefinition});
  await database().query('INSERT INTO generation_worker_heartbeats(id) VALUES($1)',[heartbeat]);
  const queued=(await database().query("SELECT id FROM generation_jobs WHERE status IN ('queued','preparing','submitting','running','ingesting') LIMIT 1")).rows[0];
  if(queued)throw new Error(`Another active generation job prevents isolated acceptance: ${queued.id}`);

  const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{cwd:process.cwd(),env:{...process.env,APP_ORIGIN:base,MCP_ENABLED:'true',MCP_V2_ENABLED:'true',MCP_PREFLIGHT_SIGNING_KEY:'workshop-acceptance-preflight-key-at-least-32-bytes',MCP_WRITE_RATE_LIMIT:'60'},stdio:['ignore','pipe','pipe']});
  let serverLogs='',projectId:string|undefined,success=false;
  server.stdout.on('data',chunk=>serverLogs+=String(chunk));server.stderr.on('data',chunk=>serverLogs+=String(chunk));
  try{
    await waitForServer(()=>serverLogs);
    const client=new Client({name:'mcp-v2-workshop-acceptance',version:'2.0.0'});
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/api/mcp/v2`),{requestInit:{headers:{Authorization:`Bearer ${token.token}`}}}));
    const call=async(name:string,args:Record<string,unknown>)=>{
      const result=await client.callTool({name,arguments:args});
      const body=result.structuredContent as any;if(result.isError||!body?.ok)throw new Error(`${name} failed: ${JSON.stringify(body)}\nServer log: ${serverLogs.slice(-3000)}`);return body.data;
    };
    const applyPrepared=async(proposal:any)=>{if(proposal.status!=='pending'||!proposal.validation.canApply)throw new Error('Prepared proposal must be directly executable');return call('mcp_apply_proposal',{proposalId:proposal.id,expectedPayloadHash:proposal.payloadHash});};

    const projectProposal=await call('mcp_create_project_proposal',{idempotencyKey:randomUUID(),title:`MCP V2 全链路验收 ${suffix}`,ratio:'16:9',language:'zh-CN'});
    const projectApplied=await applyPrepared(projectProposal);projectId=projectApplied.result.projectId;
    const models=await call('mcp_list_generation_models',{projectId,limit:100});
    const imageModel=models.items.find((item:any)=>item.modelId===imageModelId),videoModel=models.items.find((item:any)=>item.modelId===videoModelId);
    if(!imageModel?.status.available||!videoModel?.status.available)throw new Error(`Acceptance models are not available: ${JSON.stringify({imageModel,videoModel})}`);
    await call('mcp_get_generation_model',{projectId,modelId:imageModelId,expectedModelVersion:imageModel.modelVersion,expectedProviderVersion:imageModel.providerVersion});
    await call('mcp_get_generation_model',{projectId,modelId:videoModelId,expectedModelVersion:videoModel.modelVersion,expectedProviderVersion:videoModel.providerVersion});

    const imageInput={projectId,modelId:imageModelId,modelVersion:imageModel.modelVersion,providerVersion:imageModel.providerVersion,outputKind:'image',mode:'text',prompt:'夜色港湾中一座发光灯塔，电影感横幅构图。',parameters:{resolution:'1K'},media:[],referenceSelections:[]};
    const imageEstimate=await call('mcp_estimate_generation',imageInput);
    const imagePrepared=await call('mcp_prepare_generation',{idempotencyKey:randomUUID(),input:imageEstimate.normalizedInput,expectedPreflight:imageEstimate.preflight});
    const imageApplied=await applyPrepared(imagePrepared.proposal),imageJobId=imageApplied.result.jobId;
    const png=await readFile('__tests__/fixtures/media/test-purple.png');
    if(!await processGenericSubmission(async()=>response({output:{value:'https://result.generic.test/acceptance-image.png'}})))throw new Error('Image worker did not claim the acceptance job.');
    if(!await processGenericIngest(async()=>({status:200,headers:{},body:png})))throw new Error('Image ingest did not claim the acceptance job.');
    const imageGeneration=await call('mcp_get_generation',{projectId,jobId:imageJobId});
    if(imageGeneration.state!=='succeeded'||imageGeneration.results.length!==1)throw new Error('Image generation did not produce a ready asset.');
    const imageAssetId=imageGeneration.results[0].assetId;
    await call('mcp_inspect_asset',{projectId,assetId:imageAssetId,kind:'image',maxDimension:640});

    let project=await call('mcp_get_project',{projectId,view:'summary'});
    const referenceProposal=await call('mcp_create_edit_proposal',{idempotencyKey:randomUUID(),projectId,baseRevision:project.project.revision,summary:'保存生成灯塔图为场景设定',operations:[{type:'reference.upsert',referenceId:'new:lighthouse-reference',category:'scene',name:'雾港灯塔',description:'由 MCP V2 模拟图片生成任务产出的场景设定。',assetIds:[imageAssetId]}]});
    const referenceApplied=await applyPrepared(referenceProposal),referenceId=referenceApplied.result.idMap['new:lighthouse-reference'];
    const references=await call('mcp_list_references',{projectId,category:'scene',query:'雾港灯塔'});
    const savedReference=references.items.find((item:any)=>item.id===referenceId);
    if(savedReference?.description!=='由 MCP V2 模拟图片生成任务产出的场景设定。'||savedReference.assetIds.length!==1||savedReference.assetIds[0]!==imageAssetId)throw new Error('Reference readback lost description or asset linkage.');
    const refKey=randomUUID();
    const videoInput={projectId,modelId:videoModelId,modelVersion:videoModel.modelVersion,providerVersion:videoModel.providerVersion,outputKind:'video',mode:'frames',prompt:'镜头缓慢推近灯塔，灯光扫过海面，保持参考图构图。',parameters:{resolution:'768P',duration:5,ratio:'adaptive'},media:[{assetId:imageAssetId,role:'first_frame',refKey,alias:'灯塔首帧'}],referenceSelections:[{referenceId,assetId:imageAssetId,refKey}]};
    const videoEstimate=await call('mcp_estimate_generation',videoInput);
    const videoPrepared=await call('mcp_prepare_generation',{idempotencyKey:randomUUID(),input:videoEstimate.normalizedInput,expectedPreflight:videoEstimate.preflight});
    const videoApplied=await applyPrepared(videoPrepared.proposal),videoJobId=videoApplied.result.jobId;
    const mp4=await readFile('__tests__/fixtures/media/test-motion.mp4');
    if(!await processGenericSubmission(async()=>response({output:{value:'https://result.generic.test/acceptance-video.mp4'}})))throw new Error('Video worker did not claim the acceptance job.');
    if(!await processGenericIngest(async()=>({status:200,headers:{},body:mp4})))throw new Error('Video ingest did not claim the acceptance job.');
    const videoGeneration=await call('mcp_get_generation',{projectId,jobId:videoJobId});
    if(videoGeneration.state!=='succeeded'||videoGeneration.results.length!==1)throw new Error('Video generation did not produce a ready asset.');
    const videoAssetId=videoGeneration.results[0].assetId;
    await call('mcp_inspect_asset',{projectId,assetId:videoAssetId,kind:'video_frames',times:[0,0.5],maxDimension:640});

    project=await call('mcp_get_project',{projectId,view:'summary'});
    const rect={x:0.2,y:0.2,width:0.3,height:0.2};
    const operations:any[]=[
      {type:'scene.create',sceneId:'new:start',kind:'start',title:'灯塔入口',position:{x:0,y:0},bodyText:'选择是否进入风暴中的灯塔。'},
      {type:'scene.create',sceneId:'new:timed',kind:'scene',title:'限时点亮信标',position:{x:320,y:0},bodyText:'在倒计时结束前点击信标。'},
      {type:'scene.create',sceneId:'new:rapid',kind:'scene',title:'连续启动发电机',position:{x:640,y:0},bodyText:'连续点击启动备用电源。'},
      {type:'scene.create',sceneId:'new:region',kind:'scene',title:'校准灯光区域',position:{x:960,y:0},bodyText:'点击海图中的安全区域。'},
      {type:'scene.create',sceneId:'new:success',kind:'end',title:'灯塔重燃',position:{x:1280,y:-120},bodyText:'灯塔重新照亮了归航路线。'},
      {type:'scene.create',sceneId:'new:timeout',kind:'end',title:'风暴吞没港口',position:{x:1280,y:160},bodyText:'行动超时，港口陷入黑暗。'},
      {type:'generated_video.insert',sceneId:'new:start',jobId:videoJobId,clipId:'new:generated-video',startTime:0},
      {type:'activity.upsert',sceneId:'new:start',interactionId:'new:choice',label:'选择',startTime:0.2,duration:2,
       activity:{version:1,record:'choice',completion:'auto',minimum:1,
        targets:[{kind:'select',id:'choice',name:'选择',feedback:'',required:true,layout:'objects',rect:{x:0,y:0,width:1,height:1},options:[
         {id:'go',label:'进入灯塔',rect:{x:0.1,y:0.7,width:0.35,height:0.16}},
         {id:'leave',label:'离开港湾',rect:{x:0.55,y:0.7,width:0.35,height:0.16}},
        ]}],
        exits:[{id:'go',name:'进入灯塔',when:{field:'choice',equals:'go'}},{id:'leave',name:'离开港湾',when:{field:'choice',equals:'leave'}},{id:'resume',name:'其他情况',resume:true}]},
       connections:[{exitId:'go',targetSceneId:'new:timed'},{exitId:'leave',targetSceneId:'new:timeout'}]},
      ...[['timed','点亮信标','rapid'],['rapid','连续启动','region'],['region','选择安全海域','success']].map(([scene,label,next])=>({
       type:'activity.upsert',sceneId:'new:'+scene,interactionId:'new:'+scene+'-click',label,startTime:.2,duration:2,
       activity:{version:2,kind:'native',mode:'playing',record:scene,
        targets:[{id:'tap',name:label,label,kind:'inspect',action:'tap',rect,feedback:'',clickCount:scene==='rapid'?5:1,showCountdown:true,
          style:{normal:scene==='region'?{opacity:0,strokeWidth:0,showLabel:false}:{showLabel:true}}}],
        completion:{any:true},exits:[{id:'done',name:'成功'}],timeout:{id:'timeout',name:'超时'}},
       connections:[{exitId:'done',targetSceneId:'new:'+next},{exitId:'timeout',targetSceneId:'new:timeout'}]
      })),
      {type:'exit.set',sourceSceneId:'new:timed',exit:{kind:'default'},targetSceneId:'new:timeout'},
      {type:'exit.set',sourceSceneId:'new:rapid',exit:{kind:'default'},targetSceneId:'new:timeout'},
      {type:'exit.set',sourceSceneId:'new:region',exit:{kind:'default'},targetSceneId:'new:timeout'},
    ];
    const editProposal=await call('mcp_create_edit_proposal',{idempotencyKey:randomUUID(),projectId,baseRevision:project.project.revision,summary:'采用生成视频并制作四类互动验收游戏',operations});
    const editApplied=await applyPrepared(editProposal),ids=editApplied.result.idMap,revision=editApplied.result.revision;
    const structure=await call('mcp_validate_project',{projectId,expectedRevision:revision,level:'structure'});
    if(!structure.passesRequestedCheck)throw new Error(`Structure validation failed: ${JSON.stringify(structure.issues)}`);
    const enter=[
      {type:'advance',sceneId:ids['new:start'],toTime:.2},
      {type:'activity',sceneId:ids['new:start'],interactionId:ids['new:choice'],action:'set',targetId:'choice',value:'go'},
    ];
    const taps=(key:string,n=1)=>[
      {type:'advance',sceneId:ids['new:'+key],toTime:.2},
      ...Array.from({length:n},(_,i)=>({type:'temporal',sceneId:ids['new:'+key],interactionId:ids['new:'+key+'-click'],targetId:'tap',action:'tap',x:.3,y:.3,time:.5+i*.1})),
    ];
    const successPath=await call('mcp_simulate_playthrough',{projectId,expectedRevision:revision,startSceneId:ids['new:start'],steps:[
      ...enter,...taps('timed'),...taps('rapid',5),...taps('region'),
    ],expectedEndSceneId:ids['new:success']});
    const timeoutPath=await call('mcp_simulate_playthrough',{projectId,expectedRevision:revision,startSceneId:ids['new:start'],steps:[
      ...enter,...taps('timed',0),{type:'advance',sceneId:ids['new:timed'],toTime:2.2},
    ],expectedEndSceneId:ids['new:timeout']});
    if(!successPath.passed||!timeoutPath.passed)throw new Error(`Simulated success or timeout route failed: ${JSON.stringify({successPath,timeoutPath})}`);
    const preview=await call('mcp_get_preview',{projectId,expectedRevision:revision});
    const frozen=await call('mcp_freeze_version',{idempotencyKey:randomUUID(),projectId,sourceRevision:revision});
    const version=await call('mcp_get_version',{projectId,versionId:frozen.version.id});
    if(version.delivery?.deliveryState!=='frozen_private')throw new Error(`Unexpected private delivery state: ${JSON.stringify(version.delivery)}`);
    const exported=await call('mcp_export_project',{idempotencyKey:randomUUID(),projectId,expectedRevision:revision});
    const archive=await fetch(exported.download.url,{headers:{Authorization:`Bearer ${token.token}`}}),bytes=Buffer.from(await archive.arrayBuffer());
    if(!archive.ok||bytes.length!==exported.bytes||createHash('sha256').update(bytes).digest('hex')!==exported.sha256)throw new Error('Export download digest mismatch.');
    const history=await call('mcp_list_generations',{projectId,limit:20});
    if(!history.items.some((item:any)=>item.requestId===imagePrepared.requestId&&item.state==='succeeded')||!history.items.some((item:any)=>item.requestId===videoPrepared.requestId&&item.state==='succeeded'))throw new Error('Generation history cannot recover both completed requests.');
    await client.close();success=true;
    console.log(JSON.stringify({ok:true,mode:'simulated_provider',account:qaUsername,projectId,revision,image:{requestId:imagePrepared.requestId,version:imagePrepared.version,jobId:imageJobId,assetId:imageAssetId},video:{requestId:videoPrepared.requestId,version:videoPrepared.version,jobId:videoJobId,assetId:videoAssetId,explicitReferenceAssetId:imageAssetId,referenceId},scenes:6,endings:2,activityTargets:['select','tap','tap×5','transparent-tap'],structurePassed:true,simulatedPaths:{success:true,qteTimeout:true},previewUrl:preview.url,versionId:frozen.version.id,deliveryState:version.delivery.deliveryState,export:{id:exported.exportId,bytes:exported.bytes,sha256:exported.sha256},webUrl:`${base}/?project=${projectId}#preview`,modelIds:{image:imageModelId,video:videoModelId}}));
  }finally{
    await stop(server);
    await database().query('DELETE FROM generation_worker_heartbeats WHERE id=$1',[heartbeat]).catch(()=>{});
    await revokeMcpToken(actor,token.id).catch(()=>{});
    await saveModel(admin,{id:imageModelId,baseVersion:1,commandId:randomUUID(),providerId,name:`Acceptance Image ${suffix}`,model:'acceptance-image',enabled:false,isDefault:false,definition:imageDefinition}).catch(()=>{});
    await saveModel(admin,{id:videoModelId,baseVersion:1,commandId:randomUUID(),providerId,name:`Acceptance Video ${suffix}`,model:'acceptance-video',enabled:false,isDefault:false,definition:videoDefinition}).catch(()=>{});
    await saveProvider(admin,{id:providerId,baseVersion:1,commandId:randomUUID(),config:{...providerConfig,enabled:false},credential:{action:'keep'}}).catch(()=>{});
    if(!success&&projectId){
      const assets=(await database().query('SELECT id FROM assets WHERE project_id=$1',[projectId]).catch(()=>({rows:[]}))).rows;
      for(const asset of assets)await deleteMedia(`${projectId}/${asset.id}/generated`).catch(()=>{});
      await database().query('DELETE FROM projects WHERE id=$1 AND owner_id=$2',[projectId,actor.id]).catch(()=>{});
    }
    if(oldKeyring===undefined){delete process.env.MODEL_CREDENTIAL_KEYS_JSON;delete process.env.MODEL_CREDENTIAL_ACTIVE_KEY;}else{process.env.MODEL_CREDENTIAL_KEYS_JSON=oldKeyring;process.env.MODEL_CREDENTIAL_ACTIVE_KEY=oldActive;}
    if(oldModelConfiguration===undefined)delete process.env.MODEL_CONFIGURATION_ENABLED;else process.env.MODEL_CONFIGURATION_ENABLED=oldModelConfiguration;
    await database().end();
  }
}

main().catch(error=>{console.error(error instanceof Error?error.stack??error.message:error);process.exitCode=1;});
