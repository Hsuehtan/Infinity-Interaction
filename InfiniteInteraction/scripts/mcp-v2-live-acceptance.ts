import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {database} from '../server/db';
import {type Actor} from '../server/auth';
import {createMcpToken,revokeMcpToken} from '../server/mcp/auth';

const port=3116,base=`http://127.0.0.1:${port}`,serverName='infinite_interaction';
const qaUsername='qa-20260916',tokenEnvironment='INFINITE_INTERACTION_MCP_TOKEN';
const imageModelId='a9872c52-7e74-4c3b-93e3-a2549139e001';
const videoModelId='a9872c52-7e74-4c3b-93e3-a2549139e002';
const imagePrompt='电影感风暴港湾灯塔概念图，夜色、雨雾与暖色信标光束，16:9，无文字';
const videoPrompt='镜头缓慢推进，风暴中的灯塔暖光穿过雨雾，海浪自然运动，保持原始构图与电影质感，无文字';
const codexExecutable=process.env.CODEX_CLI_PATH||'codex';
const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));

async function waitForServer(logs:()=>string){
  for(let attempt=0;attempt<120;attempt++){await delay(250);try{if((await fetch(`${base}/api/health`)).ok)return;}catch{/* booting */}}
  throw new Error(`Next server did not become ready: ${logs().slice(-3000)}`);
}

async function waitForWorker(){
  for(let attempt=0;attempt<120;attempt++){
    const {rows:[row]}=await database().query("SELECT 1 ok FROM generation_worker_heartbeats WHERE updated_at>now()-interval '30 seconds' LIMIT 1");
    if(row)return;
    await delay(250);
  }
  throw new Error('Generation worker did not become healthy.');
}

async function stop(child:ChildProcess){
  if(child.exitCode!==null)return;
  child.kill('SIGTERM');
  await Promise.race([new Promise(resolve=>child.once('exit',resolve)),delay(5000)]);
  if(child.exitCode===null)child.kill('SIGKILL');
}

async function runAgent(prompt:string,schema:unknown,token:string,directory:string,label:string){
  const schemaPath=join(directory,`${label}-schema.json`),outputPath=join(directory,`${label}-result.json`);
  await writeFile(schemaPath,JSON.stringify(schema));
  const args=['exec','--ephemeral','--ignore-user-config','--skip-git-repo-check','--approve-for-me','-C',process.cwd(),'--output-schema',schemaPath,'--output-last-message',outputPath,
    '-c',`mcp_servers.${serverName}.url="${base}/api/mcp/v2"`,
    '-c',`mcp_servers.${serverName}.bearer_token_env_var="${tokenEnvironment}"`,prompt];
  const bypass='127.0.0.1,localhost';
  const child=spawn(codexExecutable,args,{cwd:process.cwd(),env:{...process.env,NO_PROXY:bypass,no_proxy:bypass,[tokenEnvironment]:token},stdio:['ignore','pipe','pipe']});
  let logs='';child.stdout.on('data',chunk=>logs+=String(chunk));child.stderr.on('data',chunk=>logs+=String(chunk));
  const exitCode=await new Promise<number>((resolve,reject)=>{
    const timeout=setTimeout(()=>{child.kill('SIGTERM');reject(new Error(`${label} Codex agent timed out.`));},600_000);
    child.once('error',error=>{clearTimeout(timeout);reject(error);});
    child.once('exit',code=>{clearTimeout(timeout);resolve(code??1);});
  });
  if(exitCode!==0)throw new Error(`${label} Codex agent exited ${exitCode}: ${logs.slice(-6000)}`);
  const text=(await readFile(outputPath,'utf8')).trim();
  try{return{result:JSON.parse(text),logs};}catch{throw new Error(`${label} Codex agent returned invalid JSON: ${text.slice(0,1200)}\n${logs.slice(-3000)}`);}
}

async function waitForJob(jobId:string,label:string){
  const active=new Set(['queued','preparing','submitting','running','ingesting','cancel_requested']);
  for(let attempt=0;attempt<240;attempt++){
    const {rows:[job]}=await database().query('SELECT id,status,last_error_code,result_asset_id,provider_task_id,updated_at FROM generation_jobs WHERE id=$1',[jobId]);
    if(!job)throw new Error(`${label} job disappeared: ${jobId}`);
    if(!active.has(job.status)){
      if(job.status!=='succeeded')throw new Error(`${label} job ended as ${job.status}: ${job.last_error_code??'unknown'}`);
      if(!job.result_asset_id)throw new Error(`${label} succeeded without a result asset.`);
      const {rows:[asset]}=await database().query('SELECT id,status,type,content_hash,expected_bytes,metadata FROM assets WHERE id=$1',[job.result_asset_id]);
      if(asset?.status!=='ready')throw new Error(`${label} asset is not ready.`);
      return{job,asset};
    }
    await delay(5000);
  }
  throw new Error(`${label} job timed out after 20 minutes: ${jobId}`);
}

const proposalSchema={type:'object',additionalProperties:false,properties:{proposalId:{type:'string'},payloadHash:{type:'string'},status:{type:'string'}},required:['proposalId','payloadHash','status']};

async function main(){
  const {rows:[user]}=await database().query<Actor>('SELECT id,username FROM users WHERE username=$1',[qaUsername]);
  if(!user)throw new Error(`Acceptance account ${qaUsername} does not exist.`);
  const actor:Actor={id:user.id,username:user.username};
  const {rows:active}=await database().query("SELECT id,status FROM generation_jobs WHERE status IN ('queued','preparing','submitting','submit_unknown','running','ingesting','cancel_requested')");
  if(active.length)throw new Error(`Active generation jobs prevent isolated live acceptance: ${active.map(row=>`${row.id}:${row.status}`).join(', ')}`);

  const token=await createMcpToken(actor,{name:`V2 live acceptance ${new Date().toISOString()}`,expiresInDays:1});
  const directory=await mkdtemp(join(tmpdir(),'ii-mcp-live-'));
  const env={...process.env,APP_ORIGIN:base,MCP_ENABLED:'true',MCP_V2_ENABLED:'true',MCP_PREFLIGHT_SIGNING_KEY:randomBytes(48).toString('base64url'),MODEL_CONFIGURATION_ENABLED:'false'};
  const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{cwd:process.cwd(),env,stdio:['ignore','pipe','pipe']});
  const worker=spawn(process.execPath,['--env-file=.env.local','--import','tsx','scripts/generation-worker.ts'],{cwd:process.cwd(),env,stdio:['ignore','pipe','pipe']});
  let serverLogs='',workerLogs='',projectId:string|undefined,imageJobId:string|undefined,videoJobId:string|undefined;
  server.stdout?.on('data',chunk=>serverLogs+=String(chunk));server.stderr?.on('data',chunk=>serverLogs+=String(chunk));
  worker.stdout?.on('data',chunk=>workerLogs+=String(chunk));worker.stderr?.on('data',chunk=>workerLogs+=String(chunk));
  try{
    await waitForServer(()=>serverLogs);await waitForWorker();
    const title=`MCP V2 真实供应商验收 ${new Date().toISOString().slice(0,10)}`;
    const created:any=(await runAgent(
      `只使用 ${serverName} MCP，不使用 shell、文件、浏览器或其他工具。调用 mcp_get_account 验证账号 displayName 为 ${qaUsername}、activeApiVersion 为 2。调用 mcp_create_project_proposal 一次：idempotencyKey=${randomUUID()}，title=${JSON.stringify(title)}，ratio=16:9，language=zh-CN。不要 apply。只返回要求的 JSON。`,
      {type:'object',additionalProperties:false,properties:{accountMatched:{type:'boolean'},proposalId:{type:'string'},payloadHash:{type:'string'},status:{type:'string'}},required:['accountMatched','proposalId','payloadHash','status']},token.token,directory,'project-prepare')).result;
    if(!created.accountMatched||created.status!=='pending')throw new Error(`Project prepare failed: ${JSON.stringify(created)}`);

    const imagePrepared:any=(await runAgent(
      `只使用 ${serverName} MCP。先对 proposalId=${created.proposalId}、expectedPayloadHash=${created.payloadHash} 调用 mcp_apply_proposal，并从结果取得 projectId。然后读取工坊与模型目录，必须选择 modelId=${imageModelId} 的“兔子 · GPT Image 2”，读取详情并使用其当前 modelVersion/providerVersion。对以下唯一图片请求调用 mcp_estimate_generation，再以 idempotencyKey=${randomUUID()} 调用 mcp_prepare_generation：outputKind=image，mode=text，prompt=${JSON.stringify(imagePrompt)}，parameters={"ratio":"16:9","resolution":"1K","quality":"auto","output_format":"png"}，media=[]，referenceSelections=[]。不要 apply 生成提案。只返回要求的 JSON。`,
      {type:'object',additionalProperties:false,properties:{projectId:{type:'string'},modelId:{type:'string'},modelVersion:{type:'integer'},providerVersion:{type:'integer'},exactMicroYuan:{type:'integer'},requestId:{type:'string'},version:{type:'integer'},proposalId:{type:'string'},payloadHash:{type:'string'},status:{type:'string'}},required:['projectId','modelId','modelVersion','providerVersion','exactMicroYuan','requestId','version','proposalId','payloadHash','status']},token.token,directory,'image-prepare')).result;
    projectId=imagePrepared.projectId;
    if(imagePrepared.modelId!==imageModelId||imagePrepared.modelVersion!==6||imagePrepared.exactMicroYuan!==28000||imagePrepared.status!=='pending')throw new Error(`Image preflight differs from approved request: ${JSON.stringify(imagePrepared)}`);

    const imageApplied:any=(await runAgent(
      `只使用 ${serverName} MCP。对已由 Web 批准的图片生成提案调用 mcp_apply_proposal：proposalId=${imagePrepared.proposalId}，expectedPayloadHash=${imagePrepared.payloadHash}。不要创建、准备或执行任何其他生成。只返回要求的 JSON。`,
      {type:'object',additionalProperties:false,properties:{proposalId:{type:'string'},status:{type:'string'},requestId:{type:'string'},requestVersion:{type:'integer'},jobId:{type:'string'},jobStatus:{type:'string'}},required:['proposalId','status','requestId','requestVersion','jobId','jobStatus']},token.token,directory,'image-apply')).result;
    imageJobId=String(imageApplied.jobId);
    if(imageApplied.status!=='applied'||imageApplied.requestId!==imagePrepared.requestId)throw new Error(`Image apply failed: ${JSON.stringify(imageApplied)}`);
    const imageReady=await waitForJob(imageJobId!,'Image');

    const referencePrepared:any=(await runAgent(
      `只使用 ${serverName} MCP。调用 mcp_get_generation(projectId=${projectId},jobId=${imageJobId})，确认 state=succeeded 且结果 assetId=${imageReady.asset.id}；调用 mcp_inspect_asset 检查该图片。读取项目 summary 后，调用 mcp_create_edit_proposal 保存该真实图片为场景设定：idempotencyKey=${randomUUID()}，summary="保存真实生成灯塔图为场景设定"，operations 仅包含 reference.upsert，referenceId="new:live-lighthouse-reference"，category="scene"，name="真实风暴港湾灯塔"，description="由 MCP V2 真实供应商图片生成任务产出的首帧设定。"，assetIds=[${JSON.stringify(imageReady.asset.id)}]。不要 apply。只返回要求的 JSON。`,
      proposalSchema,token.token,directory,'reference-prepare')).result;
    if(referencePrepared.status!=='pending')throw new Error(`Reference proposal failed: ${JSON.stringify(referencePrepared)}`);

    const refKey=randomUUID();
    const videoPrepared:any=(await runAgent(
      `只使用 ${serverName} MCP。先 apply 设定提案 proposalId=${referencePrepared.proposalId}、expectedPayloadHash=${referencePrepared.payloadHash}，从 result.idMap["new:live-lighthouse-reference"] 取得 referenceId。然后读取模型目录与 modelId=${videoModelId} 的详情，必须选择“兔子 · MiniMax-H3”当前 modelVersion/providerVersion。对以下唯一视频请求调用 mcp_estimate_generation，再以 idempotencyKey=${randomUUID()} 调用 mcp_prepare_generation：projectId=${projectId}，outputKind=video，mode=frames，prompt=${JSON.stringify(videoPrompt)}，parameters={"resolution":"768P","duration":4,"ratio":"adaptive"}，media=[{"assetId":${JSON.stringify(imageReady.asset.id)},"role":"first_frame","refKey":${JSON.stringify(refKey)},"alias":"真实灯塔首帧"}]，referenceSelections=[{"referenceId":取得的 referenceId,"assetId":${JSON.stringify(imageReady.asset.id)},"refKey":${JSON.stringify(refKey)}}]。不要 apply 视频生成提案。只返回要求的 JSON。`,
      {type:'object',additionalProperties:false,properties:{referenceId:{type:'string'},modelId:{type:'string'},modelVersion:{type:'integer'},providerVersion:{type:'integer'},exactMicroYuan:{type:'integer'},requestId:{type:'string'},version:{type:'integer'},proposalId:{type:'string'},payloadHash:{type:'string'},status:{type:'string'}},required:['referenceId','modelId','modelVersion','providerVersion','exactMicroYuan','requestId','version','proposalId','payloadHash','status']},token.token,directory,'video-prepare')).result;
    if(videoPrepared.modelId!==videoModelId||videoPrepared.modelVersion!==2||videoPrepared.providerVersion!==imagePrepared.providerVersion||videoPrepared.exactMicroYuan!==1_000_000||videoPrepared.status!=='pending')throw new Error(`Video preflight differs from approved request: ${JSON.stringify(videoPrepared)}`);

    const videoApplied:any=(await runAgent(
      `只使用 ${serverName} MCP。对已由 Web 批准的视频生成提案调用 mcp_apply_proposal：proposalId=${videoPrepared.proposalId}，expectedPayloadHash=${videoPrepared.payloadHash}。不要创建、准备或执行任何其他生成。只返回要求的 JSON。`,
      {type:'object',additionalProperties:false,properties:{proposalId:{type:'string'},status:{type:'string'},requestId:{type:'string'},requestVersion:{type:'integer'},jobId:{type:'string'},jobStatus:{type:'string'}},required:['proposalId','status','requestId','requestVersion','jobId','jobStatus']},token.token,directory,'video-apply')).result;
    videoJobId=String(videoApplied.jobId);
    if(videoApplied.status!=='applied'||videoApplied.requestId!==videoPrepared.requestId)throw new Error(`Video apply failed: ${JSON.stringify(videoApplied)}`);
    const videoReady=await waitForJob(videoJobId!,'Video');

    const editPrepared:any=(await runAgent(
      `只使用 ${serverName} MCP。调用 mcp_get_generation(projectId=${projectId},jobId=${videoJobId}) 确认 state=succeeded 且结果 assetId=${videoReady.asset.id}，并用 mcp_inspect_asset 的 video_frames 检查 0 秒与 1 秒画面。读取项目 summary 后，调用 mcp_create_edit_proposal 一次，summary="采用真实生成视频并制作互动验收游戏"。operations 必须依次为：
1) 创建 start 场景 new:start，标题“真实灯塔入口”；scene 场景 new:timed，标题“限时点亮信标”；scene 场景 new:rapid，标题“连续启动发电机”；scene 场景 new:region，标题“校准灯光区域”；end 场景 new:success，标题“灯塔重燃”；end 场景 new:timeout，标题“风暴吞没港口”。使用合理且不同的画布位置。
2) generated_video.insert：sceneId=new:start，jobId=${videoJobId}，clipId=new:live-video，startTime=0。
3) 在 new:start 创建 choice 互动 new:choice，0.1 秒开始、1.5 秒时长；“进入灯塔”到 new:timed，“离开港湾”到 new:timeout。
4) 在 new:timed 创建 timed_click 互动 new:timed-click，0.1 秒开始、1.5 秒时长，成功到 new:rapid，超时到 new:timeout。
5) 在 new:rapid 创建 rapid_click 互动 new:rapid-click，0.1 秒开始、1.5 秒时长，clickCount=5，成功到 new:region，超时到 new:timeout。
6) 在 new:region 创建 region 互动 new:region-click，0.1 秒开始、1.5 秒时长，成功到 new:success，超时到 new:timeout。
所有互动 rect 使用 {"x":0.2,"y":0.2,"width":0.3,"height":0.2}；choice 两个 option rect 分别使用 {"x":0.1,"y":0.7,"width":0.35,"height":0.16} 和 {"x":0.55,"y":0.7,"width":0.35,"height":0.16}。最后为 timed/rapid/region 各设置 default exit 到 new:timeout。不要 apply。只返回要求的 JSON。`,
      proposalSchema,token.token,directory,'edit-prepare')).result;
    if(editPrepared.status!=='pending')throw new Error(`Interactive edit proposal failed: ${JSON.stringify(editPrepared)}`);

    const final:any=(await runAgent(
      `只使用 ${serverName} MCP。apply 编辑提案 proposalId=${editPrepared.proposalId}、expectedPayloadHash=${editPrepared.payloadHash}。从 result.idMap 取得六个场景及四个互动的真实 ID。随后：1) mcp_validate_project level=structure；2) mcp_simulate_playthrough 验证选择进入灯塔、timed/rapid/region 全成功并抵达 success；3) 再模拟进入灯塔后 timed timeout 抵达 timeout；4) mcp_get_preview；5) mcp_freeze_version；6) mcp_get_version 确认 deliveryState=frozen_private；7) mcp_export_project。不要发布 public/unlisted，不要再生成素材。只返回要求的 JSON。`,
      {type:'object',additionalProperties:false,properties:{projectId:{type:'string'},revision:{type:'integer'},sceneCount:{type:'integer'},endingCount:{type:'integer'},interactionTemplates:{type:'array',items:{type:'string'}},structurePassed:{type:'boolean'},successPathPassed:{type:'boolean'},timeoutPathPassed:{type:'boolean'},previewUrl:{type:'string'},versionId:{type:'string'},deliveryState:{type:'string'},exportId:{type:'string'},exportBytes:{type:'integer'},exportSha256:{type:'string'}},required:['projectId','revision','sceneCount','endingCount','interactionTemplates','structurePassed','successPathPassed','timeoutPathPassed','previewUrl','versionId','deliveryState','exportId','exportBytes','exportSha256']},token.token,directory,'final')).result;
    if(final.projectId!==projectId||!final.structurePassed||!final.successPathPassed||!final.timeoutPathPassed||final.deliveryState!=='frozen_private')throw new Error(`Final project validation failed: ${JSON.stringify(final)}`);
    const jobs=(await database().query('SELECT id,status,request_id,request_version,result_asset_id,provider_task_id FROM generation_jobs WHERE project_id=$1 ORDER BY created_at',[projectId])).rows;
    if(jobs.length!==2||jobs.some(job=>job.status!=='succeeded'))throw new Error(`Expected exactly two successful supplier jobs: ${JSON.stringify(jobs)}`);
    const archive=await fetch(`${base}/api/mcp/files/exports/${final.exportId}`,{headers:{Authorization:`Bearer ${token.token}`}}),bytes=Buffer.from(await archive.arrayBuffer());
    if(!archive.ok||bytes.length!==final.exportBytes||createHash('sha256').update(bytes).digest('hex')!==final.exportSha256)throw new Error('Export digest verification failed.');
    console.log(JSON.stringify({ok:true,mode:'live_provider',agent:'local Codex CLI',account:qaUsername,projectId,revision:final.revision,image:{modelId:imageModelId,modelVersion:6,providerVersion:imagePrepared.providerVersion,exactMicroYuan:28000,prompt:imagePrompt,requestId:imagePrepared.requestId,version:imagePrepared.version,jobId:imageJobId,assetId:imageReady.asset.id,contentHash:imageReady.asset.content_hash,bytes:Number(imageReady.asset.expected_bytes)},referenceId:videoPrepared.referenceId,video:{modelId:videoModelId,modelVersion:2,providerVersion:videoPrepared.providerVersion,exactMicroYuan:1_000_000,prompt:videoPrompt,requestId:videoPrepared.requestId,version:videoPrepared.version,jobId:videoJobId,providerTaskId:videoReady.job.provider_task_id,assetId:videoReady.asset.id,contentHash:videoReady.asset.content_hash,bytes:Number(videoReady.asset.expected_bytes),explicitReferenceAssetId:imageReady.asset.id},supplierJobCount:jobs.length,scenes:final.sceneCount,endings:final.endingCount,interactionTemplates:final.interactionTemplates,structurePassed:true,simulatedPaths:{success:true,qteTimeout:true},previewUrl:`http://127.0.0.1:3100/?project=${projectId}#preview`,versionId:final.versionId,deliveryState:final.deliveryState,export:{id:final.exportId,bytes:final.exportBytes,sha256:final.exportSha256}}));
  }catch(error){
    throw new Error(`${error instanceof Error?error.stack??error.message:error}\nServer log: ${serverLogs.slice(-3000)}\nWorker log: ${workerLogs.slice(-3000)}\nPartial: ${JSON.stringify({projectId,imageJobId,videoJobId})}`);
  }finally{
    await stop(worker);await stop(server);
    await revokeMcpToken(actor,token.id).catch(()=>{});
    await rm(directory,{recursive:true,force:true});
    await database().end();
  }
}

main().catch(error=>{console.error(error instanceof Error?error.message:error);process.exitCode=1;});
