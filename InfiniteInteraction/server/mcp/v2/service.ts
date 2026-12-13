import {advancedCapabilities} from '../../../shared/mcp-contracts-v2';
import {initialCheckpoints} from '../../../shared/checkpoint-policy';
import {privatePackage,uploadPackage,listPackages} from '../../interaction-packages';
import {emptyAchievements,achievementReferences,componentAchievementIds,componentAssetIds} from '../../../shared/achievements';
import type {ProjectDocument} from '../../../app/infinite/model';
import {activeGenerationPredicate} from '../../generation/concurrency';
import {createHash,randomUUID} from 'node:crypto';
import type {McpActor} from '../auth';
import type {McpV2ToolName} from '../../../shared/mcp-contracts-v2';
import {MCP_V2_TOOL_NAMES,GAME_CREATION_CAPABILITIES} from '../../../shared/mcp-contracts-v2';
import {callMcpTool} from '../service';
import {catalog,runtime} from '../../models/generic/service';
import {database,transaction} from '../../db';
import {AppError,requireCondition} from '../../errors';
import {activeAdapters} from '../../models/adapters/registry';
import {freezeMedia,createGenericRequest} from '../../models/generic/generation';
import {effectiveParameters,type GenericInput} from '../../../shared/generic/contracts';
import {freezeReferenceSelections} from '../../generation/reference-snapshot';
import {createPreflightV2,hashCanonicalV2,hashEstimateV2,verifyPreflightV2,type PreflightV2} from './preflight';
import {projectGenerationStateV2} from './generation-state';
import {applyProposal,getProposal,idempotentDirect,proposalView,resultIdentity} from '../proposals';
import {cursorScopeV2,generationCursorV2,modelCursorV2,proposalCursorV2,readGenerationCursorV2,readModelCursorV2,readProposalCursorV2} from './cursor';
import {cancelGenerationRequest} from '../../generation/requests';
import {cancelGenerationJob,retryGenerationIngest} from '../../generation/actions';
import {mcpRateLimitConfig} from '../rate-limit';

function canonical(value:unknown):unknown{
  if(Array.isArray(value))return value.map(canonical);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([,item])=>item!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)]));
  return value;
}
export const digestV2=(value:unknown)=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const baseUrl=()=>{const value=process.env.APP_ORIGIN;requireCondition(value,503,'MISSING_ORIGIN','服务尚未完成安全配置。');return value.replace(/\/$/,'');};
const modelSummary=(model:any)=>({
  modelId:model.id,name:model.name,modelVersion:Number(model.version),providerVersion:Number(model.providerVersion),outputKind:model.outputKind,
  source:model.source,consumptionMode:model.consumptionMode,isDefault:!!model.isDefault,
  status:{available:!!model.status.available,code:model.status.code,reason:model.status.reason},
});
const capability=(model:any)=>({
  version:model.definition.version,
  outputKind:model.definition.outputKind,
  modes:model.definition.modes,
  parameters:model.definition.parameters,
  constraints:model.definition.constraints??[],
  limits:{promptCharacters:7000 as const,mediaInputs:12 as const,referenceSelections:12 as const,totalMediaBytes:45_000_000 as const,maxResultAssets:1 as const},
});
const versionProjection=(value:any)=>({
  id:value.id,number:Number(value.number),sourceRevision:Number(value.sourceRevision),status:value.status,
  buildGeneration:Number(value.buildGeneration??0),createdAt:value.createdAt,errorCode:value.errorCode??value.error??null,
  publicUrl:value.publicUrl??(value.url?`${baseUrl()}${value.url}`:null),
});

const consumptionView=(value:any)=>value.mode==='none'
  ?{mode:'none' as const,status:'not_applicable' as const,notice:'个人供应商可能收费，本产品不提供费用预估或扣费。' as const}
  :{mode:'estimate_only' as const,status:'ready' as const,currency:'CNY' as const,exactMicroYuan:Number(value.exactMicroYuan),breakdown:value.breakdown,ruleVersion:value.ruleVersion,basis:value.basis,expiresAt:value.expiresAt,notice:'仅作产品消耗预估；实际供应商结算以其账户为准。'};

async function generationPreflight(actor:McpActor,input:any){
  const value=await catalog(actor,input.projectId,input.outputKind),models=value.models as any[];
  const model=models.find(item=>item.id===input.modelId);
  requireCondition(model,404,'NOT_FOUND','模型不存在或没有访问权限。');
  requireCondition(Number(model.version)===input.modelVersion&&Number(model.providerVersion)===input.providerVersion,409,'MODEL_CHANGED','模型或供应商版本已变化。');
  const normalized:GenericInput={schemaVersion:3,modelId:input.modelId,outputKind:input.outputKind,mode:input.mode,prompt:input.prompt.trim(),parameters:effectiveParameters(model.definition,input.parameters),media:input.media,referenceSelections:input.referenceSelections};
  try{
    const frozen=await transaction(async client=>{
      const {rows:[project]}=await client.query('SELECT revision,document FROM projects WHERE id=$1 AND owner_id=$2',[input.projectId,actor.id]);
      requireCondition(project,404,'NOT_FOUND','项目不存在或没有访问权限。');
      const media=await freezeMedia(client,input.projectId,normalized,model.definition,{enrich:false});
      return{media,referenceSnapshot:freezeReferenceSelections(project.document,normalized.referenceSelections,normalized.media)};
    });
    let rawConsumption:any;
    if(model.source==='personal')rawConsumption={mode:'none',status:'not_applicable'};
    else{
      const adapter=activeAdapters.find(item=>item.modelId===model.id&&item.version===model.version);
      requireCondition(adapter?.prepare&&adapter.estimate,409,'PRICE_UNAVAILABLE','当前模型版本没有可用预估器。');
      rawConsumption=adapter.estimate(adapter.prepare(normalized,frozen.media));
    }
    const consumption=consumptionView(rawConsumption);
    const normalizedInput={...input,prompt:normalized.prompt,parameters:normalized.parameters};
    const inputHash=hashCanonicalV2(normalizedInput);
    const dependencyHash=hashCanonicalV2({modelId:model.id,modelVersion:model.version,providerVersion:model.providerVersion,definition:model.definition,media:frozen.media,referenceSnapshot:frozen.referenceSnapshot});
    const estimateHash=hashEstimateV2(consumption);
    const expiresAt=rawConsumption.mode==='estimate_only'?new Date(rawConsumption.expiresAt).getTime():undefined;
    if(!model.status.available)return{model,normalized,normalizedInput,consumption,inputHash,dependencyHash,estimateHash,preflight:null,issue:{code:model.status.code,severity:'error' as const,path:'',message:model.status.reason}};
    return{model,normalized,normalizedInput,consumption,inputHash,dependencyHash,estimateHash,preflight:createPreflightV2(actor.id,input.projectId,{inputHash,dependencyHash,estimateHash},Date.now(),expiresAt)};
  }catch(error){
    if(error instanceof AppError&&['INVALID_GENERATION_REQUEST','INVALID_MEDIA','REFERENCE_UNAVAILABLE','REFERENCE_LIMIT_EXCEEDED','PRICE_UNAVAILABLE'].includes(error.code))return{model,normalized,normalizedInput:null,consumption:null,inputHash:null,dependencyHash:null,estimateHash:null,preflight:null,issue:{code:error.code,severity:'error' as const,path:'',message:error.message}};
    throw error;
  }
}

function assertExpectedPreflight(actor:McpActor,projectId:string,expected:PreflightV2,current:{inputHash:string;dependencyHash:string;estimateHash:string}){
  verifyPreflightV2(actor.id,projectId,expected);
  requireCondition(expected.inputHash===current.inputHash,409,'INPUT_CHANGED','生成输入已变化，请重新预估。');
  requireCondition(expected.dependencyHash===current.dependencyHash,409,'DEPENDENCY_CHANGED','模型、素材或设定已变化，请重新预估。');
  requireCondition(expected.estimateHash===current.estimateHash,409,'ESTIMATE_CHANGED','生成预估已变化，请重新预估。');
}

const generationProposalView=(row:any,payload:any)=>({id:row.id,contractVersion:2 as const,kind:'generation_submit' as const,projectId:row.project_id,status:proposalView(row).status,payloadHash:row.payload_hash,summary:row.summary,generation:{requestId:row.generation_request_id,version:Number(row.generation_request_version),inputHash:payload.inputHash,dependencyHash:payload.dependencyHash,estimateHash:payload.estimateHash},validation:{canApprove:row.validation?.canApprove!==false,canApply:proposalView(row).validation.canApply,issues:row.validation?.issues??[]},approval:row.approved_at?{approvedAt:new Date(row.approved_at).toISOString(),payloadHash:row.payload_hash}:null,expiresAt:new Date(row.expires_at).toISOString(),reviewUrl:`${baseUrl()}/?proposal=${encodeURIComponent(row.id)}#agent-review`,result:row.result??null});

async function prepareOrRevise(actor:McpActor,tool:'mcp_prepare_generation'|'mcp_revise_generation',input:any,current:any,traceId?:string){
  const projectId=tool==='mcp_prepare_generation'?input.input.projectId:input.projectId;
  const requestHash=hashCanonicalV2({apiVersion:'2',toolName:tool,input});
  return transaction(async client=>{
    const {rows:[prior]}=await client.query('SELECT * FROM mcp_requests WHERE user_id=$1 AND idempotency_key=$2 FOR UPDATE',[actor.id,input.idempotencyKey]);
    if(prior){requireCondition(prior.tool_name===tool&&prior.request_hash===requestHash,409,'IDEMPOTENCY_CONFLICT','幂等键已用于其他工具或内容。');requireCondition(prior.status==='complete'&&prior.response,409,'REQUEST_IN_PROGRESS','相同请求正在执行。');return prior.response;}
    const ledgerId=randomUUID(),proposalId=randomUUID();
    let requestId=randomUUID(),messageId=randomUUID(),baseVersion=0,supersededProposalId:string|null=null;
    if(tool==='mcp_revise_generation'){
      requireCondition(input.input.projectId===projectId,400,'INVALID_ARGUMENT','input.projectId 必须与外层 projectId 一致。');
      const {rows:[old]}=await client.query('SELECT * FROM generation_requests WHERE id=$1 AND version=$2 AND project_id=$3 FOR UPDATE',[input.requestId,input.baseVersion,projectId]);
      requireCondition(old&&old.status==='pending',409,'REQUEST_NOT_EDITABLE','仅最新待确认请求可以改版。');
      const {rows:[latest]}=await client.query('SELECT max(version)::int version FROM generation_requests WHERE id=$1',[input.requestId]);
      requireCondition(Number(latest.version)===input.baseVersion,409,'REQUEST_VERSION_CONFLICT','生成请求已有更新版本。');
      requireCondition(old.request_snapshot?.schemaVersion===3,409,'REQUEST_UPGRADE_REQUIRED','旧请求需要以新的 V2 请求替代。');
      requireCondition(old.request_snapshot.outputKind===input.input.outputKind,409,'REQUEST_KIND_CHANGED','改版不能改变输出类型。');
      requestId=input.requestId;messageId=old.message_id;baseVersion=input.baseVersion;
      const {rows:[oldProposal]}=await client.query("SELECT id FROM mcp_proposals WHERE kind='generation_submit' AND project_id=$1 AND generation_request_id=$2 AND generation_request_version=$3 AND status IN ('pending','approved') FOR UPDATE",[projectId,requestId,baseVersion]);
      supersededProposalId=oldProposal?.id??null;
    }else{
      await client.query(`INSERT INTO conversation_messages(project_id,sequence,id,client_message_id,role,body,request_hash,created_by)
        SELECT $1,COALESCE(MAX(sequence),0)+1,$2,$2,'user',$3,$4,$5 FROM conversation_messages WHERE project_id=$1`,[projectId,messageId,current.normalized.prompt,current.inputHash,actor.id]);
    }
    const request=await createGenericRequest(client,actor,projectId,{...current.normalized,commandId:input.idempotencyKey,requestId,baseVersion,messageId,target:{kind:'project'},...(input.retryOfJobId?{retryOfJobId:input.retryOfJobId}:{})},{source:'mcp',tokenId:actor.tokenId,tool,traceId});
    if(supersededProposalId)await client.query("UPDATE mcp_proposals SET status='stale',reason=$2,updated_at=now() WHERE id=$1",[supersededProposalId,{code:'REQUEST_SUPERSEDED',message:'生成请求已改版。'}]);
    const payload={contractVersion:2,requestId:request.id,version:Number(request.version),inputHash:current.inputHash,dependencyHash:current.dependencyHash,estimateHash:current.estimateHash};
    const payloadHash=hashCanonicalV2(payload),summary=`提交${current.normalized.outputKind==='image'?'图片':'视频'}生成：${current.normalized.prompt.slice(0,80)}`;
    await client.query("INSERT INTO mcp_requests(id,user_id,token_id,idempotency_key,tool_name,request_hash,status,api_version) VALUES($1,$2,$3,$4,$5,$6,'running',2)",[ledgerId,actor.id,actor.tokenId,input.idempotencyKey,tool,requestHash]);
    const proposalExpiresAt=current.consumption.mode==='estimate_only'?new Date(Math.min(Date.now()+86_400_000,new Date(current.consumption.expiresAt).getTime())):new Date(Date.now()+86_400_000);
    const {rows:[proposal]}=await client.query(`INSERT INTO mcp_proposals(id,user_id,token_id,request_id,kind,project_id,payload,payload_hash,compiler_version,changes,validation,dependencies,summary,expires_at,generation_request_id,generation_request_version)
      VALUES($1,$2,$3,$4,'generation_submit',$5,$6,$7,2,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,[proposalId,actor.id,actor.tokenId,ledgerId,projectId,JSON.stringify(payload),payloadHash,JSON.stringify([{kind:'submit',objectType:'generation',objectId:request.id,description:'提交冻结的生成请求'}]),JSON.stringify({canApprove:true,issues:[]}),JSON.stringify({inputHash:current.inputHash,dependencyHash:current.dependencyHash,estimateHash:current.estimateHash}),summary,proposalExpiresAt,request.id,Number(request.version)]);
    await client.query('UPDATE mcp_proposals SET contract_version=2 WHERE id=$1',[proposalId]);
    const response={projectId,requestId:request.id,version:Number(request.version),messageId:request.messageId,requestStatus:'pending',inputHash:current.inputHash,dependencyHash:current.dependencyHash,consumption:consumptionView(request.estimate),proposal:generationProposalView(proposal,payload),providerCallStarted:false,historyUrl:`${baseUrl()}/?project=${projectId}#workshop`,...(tool==='mcp_revise_generation'?{supersededVersion:baseVersion,supersededProposalId}:{})};
    await client.query("UPDATE mcp_requests SET status='complete',response=$2,updated_at=now() WHERE id=$1",[ledgerId,response]);
    return response;
  });
}

function allowed(allowedValue:boolean,reasonCode:string,reason:string){return allowedValue?{allowed:true,reasonCode:null,reason:null}:{allowed:false,reasonCode,reason};}
type GenerationListQuery={outputKind?:string;source?:string;state?:string;requestId?:string;after?:{createdAt:string;requestId:string;version:number};limit?:number};
async function generationRows(actor:McpActor,projectId:string,filter:GenerationListQuery={}){
  requireCondition((await database().query('SELECT 1 FROM projects WHERE id=$1 AND owner_id=$2',[projectId,actor.id])).rowCount,404,'NOT_FOUND','项目不存在或没有访问权限。');
  const values:any[]=[projectId],clauses=['r.project_id=$1'];
  if(filter.outputKind){values.push(filter.outputKind);clauses.push(`r.request_snapshot->>'outputKind'=$${values.length}`);}
  if(filter.source){values.push(filter.source);clauses.push(`r.source=$${values.length}`);}
  if(filter.requestId){values.push(filter.requestId);clauses.push(`r.id=$${values.length}`);}
  if(filter.after){values.push(filter.after.createdAt,filter.after.requestId,filter.after.version);clauses.push(`(r.created_at,r.id,r.version)<($${values.length-2}::timestamptz,$${values.length-1}::uuid,$${values.length}::int)`);}
  if(filter.state){values.push(filter.state);clauses.push(`(CASE
    WHEN j.status IS NOT NULL AND j.status NOT IN ('queued','preparing','submitting','submit_unknown','running','ingesting','succeeded','failed','cancel_requested','cancelled') THEN 'needs_attention'
    WHEN j.status IN ('submit_unknown','cancel_requested') OR (r.status='submitted' AND j.id IS NULL) THEN 'needs_attention'
    WHEN j.status='succeeded' AND NOT(a.id IS NOT NULL AND a.status='ready' AND a.archived_at IS NULL AND a.content_hash~'^[a-f0-9]{64}$') THEN 'needs_attention'
    WHEN j.status='succeeded' THEN 'succeeded'
    WHEN j.status='failed' AND (j.result_url IS NOT NULL OR j.result_asset_id IS NOT NULL) AND j.last_error_code IN ('RESULT_INGEST_FAILED','IMAGE_RESULT_INGEST_FAILED','GENERIC_INGEST_FAILED') THEN 'needs_attention'
    WHEN j.status='failed' THEN 'failed'
    WHEN j.status='cancelled' OR (j.id IS NULL AND r.status='cancelled') THEN 'cancelled'
    WHEN j.status IN ('queued','preparing','submitting','running','ingesting') THEN 'active'
    WHEN j.id IS NULL AND (r.status IN ('superseded','expired') OR r.status='pending' AND p.status IN ('rejected','cancelled','expired','stale','invalidated')) THEN 'inactive'
    WHEN j.id IS NULL AND r.status='pending' THEN 'pending_confirmation'
    ELSE 'needs_attention' END)=$${values.length}`);}
  if(filter.limit!==undefined){values.push(filter.limit);}
  return(await database().query(`SELECT r.*,j.id job_id,j.status job_status,j.last_error_code,j.provider_task_id,j.result_url,j.result_asset_id,j.created_at job_created_at,j.updated_at job_updated_at,CASE WHEN j.status IN ('succeeded','failed','cancelled') THEN j.updated_at ELSE NULL END completed_at,
    p.id proposal_id,p.status proposal_status,p.payload_hash,p.compiler_version,r.origin_tool,
    a.id asset_id,a.type asset_type,a.name asset_name,a.status asset_status,a.archived_at asset_archived_at,a.content_hash,a.expected_bytes,a.metadata asset_metadata,a.updated_at asset_updated_at,
    (SELECT max(r2.version) FROM generation_requests r2 WHERE r2.id=r.id) latest_version
    FROM generation_requests r
    LEFT JOIN generation_jobs j ON j.request_id=r.id AND j.request_version=r.version
    LEFT JOIN LATERAL (SELECT * FROM mcp_proposals x WHERE x.kind='generation_submit' AND x.project_id=r.project_id AND x.generation_request_id=r.id AND x.generation_request_version=r.version ORDER BY x.created_at DESC LIMIT 1) p ON true
    LEFT JOIN assets a ON a.id=j.result_asset_id
    WHERE ${clauses.join(' AND ')} ORDER BY r.created_at DESC,r.id DESC,r.version DESC${filter.limit!==undefined?` LIMIT $${values.length}`:''}`,values)).rows;
}
async function listProposalsV2(actor:McpActor,input:any){
  const scope=cursorScopeV2({userId:actor.id,projectId:input.projectId??null,status:input.status??null,kind:input.kind??null,contractVersion:input.contractVersion??null});
  const after=input.cursor?readProposalCursorV2(input.cursor,scope):null;
  const values:any[]=[actor.id];
  const clauses=['user_id=$1'];
  for(const [column,value]of [['project_id',input.projectId],['status',input.status],['kind',input.kind],['contract_version',input.contractVersion]] as const)if(value!==undefined){values.push(value);clauses.push(`${column}=$${values.length}`);}
  if(after){values.push(after.createdAt,after.proposalId);clauses.push(`(created_at,id)<($${values.length-1}::timestamptz,$${values.length}::uuid)`);}
  const limit=input.limit??20;values.push(limit+1);
  const rows=(await database().query(`SELECT * FROM mcp_proposals WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC,id DESC LIMIT $${values.length}`,values)).rows;
  const page=rows.slice(0,limit),last=page.at(-1);
  return{items:page.map((row:any)=>{const item=proposalView(row);return{id:item.id,contractVersion:item.contractVersion,kind:item.kind,projectId:item.projectId,status:item.status,summary:item.summary,createdAt:item.createdAt,expiresAt:item.expiresAt,reviewUrl:item.reviewUrl,generation:row.kind==='generation_submit'?{requestId:row.generation_request_id,version:Number(row.generation_request_version)}:null,result:resultIdentity(item.result)};}),nextCursor:rows.length>limit&&last?proposalCursorV2(scope,{createdAt:new Date(last.created_at).toISOString(),proposalId:last.id}):null};
}
function generationProjection(row:any){
  const snapshot=row.request_snapshot??{},modelVersion=Number(row.connection_version),providerVersion=Number(row.execution_snapshot?.providerVersion);
  const isV2=snapshot.schemaVersion===3&&Array.isArray(snapshot.referenceSelections)&&snapshot.referenceSelections.every((item:any)=>item.refKey)&&Number.isInteger(modelVersion)&&modelVersion>0&&Number.isInteger(providerVersion)&&providerVersion>0;
  const input=isV2?{projectId:row.project_id,modelId:snapshot.modelId,modelVersion,providerVersion,outputKind:snapshot.outputKind,mode:snapshot.mode,prompt:snapshot.prompt,parameters:snapshot.parameters,media:(snapshot.media??[]).map((item:any)=>({assetId:item.assetId,role:item.role,refKey:item.refKey,...(item.alias?{alias:item.alias}:{})})),referenceSelections:snapshot.referenceSelections??[]}:null;
  const resultReady=row.job_status==='succeeded'&&row.asset_id&&row.asset_status==='ready'&&!row.asset_archived_at&&/^[a-f0-9]{64}$/.test(row.content_hash??'');
  // result_asset_id is allocated before submission and does not prove that a
  // supplier result exists. Only a result URL/private-result marker or a ready
  // asset blocks regeneration.
  const state=projectGenerationStateV2({requestStatus:row.status,job:row.job_id?{status:row.job_status,errorCode:row.last_error_code,hasProviderResult:!!(row.result_url||resultReady)}:null,proposalStatus:row.proposal_status??null,resultReady:!!resultReady});
  const source=['web','mcp'].includes(row.source)?row.source:'unknown';
  const reviseAllowed=!row.job_id&&row.status==='pending'&&isV2&&Number(row.version)===Number(row.latest_version);
  const cancelJobAllowed=!!row.job_id&&['queued','preparing'].includes(row.job_status)&&!row.provider_task_id;
  const retryIngestAllowed=state.nextAction==='retry_ingest';
  const regenerateAllowed=row.job_status==='failed'&&!row.result_url&&!resultReady;
  const results=resultReady?[{assetId:row.asset_id,type:row.asset_type,name:row.asset_name,status:'ready' as const,contentHash:row.content_hash,assetVersion:hashCanonicalV2({name:row.asset_name,status:row.asset_status,updatedAt:new Date(row.asset_updated_at).toISOString()}),mime:row.asset_metadata?.mime??'application/octet-stream',bytes:Number(row.expected_bytes),duration:row.asset_metadata?.duration??null,width:Number(row.asset_metadata?.width??0),height:Number(row.asset_metadata?.height??0),hasAudio:row.asset_type==='video'?!!row.asset_metadata?.hasAudio:null}]:[];
  const legacy=!isV2;
  const issues=[...(legacy?[{code:'GENERATION_LEGACY_INPUT',severity:'warning' as const,path:'',message:'历史请求无法无损投影为 V2 GenerationInput。'}]:[]),...(state.issueCode?[{code:state.issueCode,severity:'error' as const,path:'',message:'生成状态需要在工坊中核对。'}]:[])];
  const consumption=!legacy&&row.estimate?.mode&&['none','estimate_only'].includes(row.estimate.mode)?consumptionView(row.estimate):null;
  return{projectId:row.project_id,requestId:row.id,version:Number(row.version),latestVersion:Number(row.latest_version),messageId:row.message_id,requestStatus:row.status,state:state.state,source,originTool:row.origin_tool??null,retryOfJobId:row.context_snapshot?.retryOfJobId??null,input,legacy,inputHash:input?hashCanonicalV2(input):null,consumption,proposalId:row.proposal_id??null,proposalStatus:row.proposal_status??null,job:row.job_id?{id:row.job_id,status:['queued','preparing','submitting','submit_unknown','running','ingesting','succeeded','failed','cancel_requested','cancelled'].includes(row.job_status)?row.job_status:'unknown',error:row.last_error_code?{code:row.last_error_code,message:'生成任务未完成。'}:null,createdAt:new Date(row.job_created_at).toISOString(),updatedAt:new Date(row.job_updated_at).toISOString(),completedAt:row.completed_at?new Date(row.completed_at).toISOString():null}:null,actions:{revise:allowed(reviseAllowed,'REQUEST_NOT_EDITABLE','仅最新待确认 V2 请求可以改版。'),cancelRequest:allowed(!row.job_id&&row.status==='pending','REQUEST_NOT_CANCELLABLE','请求已提交或不再待确认。'),cancelJob:allowed(cancelJobAllowed,'JOB_NOT_CANCELLABLE','只可取消尚未提交供应商的任务。'),retryIngest:allowed(retryIngestAllowed,'INGEST_RETRY_UNAVAILABLE','当前没有可恢复的供应商结果。'),regenerate:allowed(regenerateAllowed,'REGENERATION_UNSAFE','当前状态不能安全创建重新生成请求。'),adopt:allowed(!!resultReady,'RESULT_NOT_READY','结果素材尚未就绪。')},results,issues,nextAction:state.nextAction,reviewUrl:row.proposal_id&&['pending','approved'].includes(row.proposal_status)?`${baseUrl()}/?proposal=${encodeURIComponent(row.proposal_id)}#agent-review`:null,historyUrl:`${baseUrl()}/?project=${row.project_id}#workshop`,pollAfterMs:state.pollAfterMs};
}

export async function callMcpToolV2(actor:McpActor,name:McpV2ToolName,input:any,context:{traceId?:string}={}):Promise<{data:any;warnings?:any[];media?:Array<{type:'image'|'audio';data:string;mimeType:string}>}>{
  switch(name){
    case 'mcp_get_checkpoint_policy':{
      const {rows:[row]}=await database().query('SELECT document,revision FROM projects WHERE id=$1 AND owner_id=$2',[input.projectId,actor.id]);
      requireCondition(row,404,'NOT_FOUND','项目不存在。');
      requireCondition(input.expectedRevision===undefined||input.expectedRevision===row.revision,409,'REVISION_CONFLICT','项目已更新。');
      return {data:{projectId:input.projectId,revision:row.revision,policy:row.document.checkpoints??initialCheckpoints}};
    }
    case 'mcp_list_interaction_packages':return {data:await listPackages(actor,input.projectId,input.offset,input.limit)};
    case 'mcp_put_interaction_package':return {data:await uploadPackage(actor,input.projectId,input.package)};
    case 'mcp_get_interaction_package':return {data:await privatePackage(actor,input.projectId,input.digest)};
    case 'mcp_list_achievements':case 'mcp_list_achievement_components':case 'mcp_get_achievement_component':{
      const {rows:[row]}=await database().query<{document:ProjectDocument;revision:number}>('SELECT document,revision FROM projects WHERE id=$1 AND owner_id=$2',[input.projectId,actor.id]);
      requireCondition(row,404,'NOT_FOUND','项目不存在。');
      requireCondition(input.expectedRevision===undefined||input.expectedRevision===row.revision,409,'REVISION_CONFLICT','项目已更新。');
      const system=row.document.achievements??emptyAchievements();
      if(name==='mcp_get_achievement_component'){
        const component=system.components.find(c=>c.id===input.componentId);requireCondition(component,404,'NOT_FOUND','组件不存在。');
        return{data:{projectId:input.projectId,revision:row.revision,component,achievementIds:componentAchievementIds(component),assetIds:componentAssetIds(component),uses:achievementReferences(system,row.document.graph,'component',component.id)}};
      }
      const items=name==='mcp_list_achievements'?system.definitions.map(definition=>{const uses=achievementReferences(system,row.document.graph,'definition',definition.id);return{definition,uses,referenceCount:uses.length};}):system.components.map(component=>({id:component.id,name:component.name,width:component.width,height:component.height,achievementIds:componentAchievementIds(component),referenceCount:achievementReferences(system,row.document.graph,'component',component.id).length}));
      const scope=cursorScopeV2({tool:name,userId:actor.id,projectId:input.projectId}),snapshot=hashCanonicalV2({revision:row.revision,items});
      const offset=input.cursor?readModelCursorV2(input.cursor,scope,snapshot):0,limit=input.limit??20;
      return{data:{projectId:input.projectId,revision:row.revision,items:items.slice(offset,offset+limit),nextCursor:offset+limit<items.length?modelCursorV2(scope,snapshot,offset+limit):null}};
    }
    case 'mcp_get_account':{
      const inherited=await callMcpTool(actor,'mcp_get_account',{});
      return{data:{...inherited.data,capabilities:{...inherited.data.capabilities,advanced:advancedCapabilities,apiVersions:['1','2'],activeApiVersion:'2',gameCreation:GAME_CREATION_CAPABILITIES,enabledTools:[...MCP_V2_TOOL_NAMES],workshop:{read:true,reviseRequest:true,explicitReferences:true,batchWebApproval:true}},confirmationPolicy:{...inherited.data.confirmationPolicy,generationBatchApproval:{enabled:true,maxItems:20}},limits:{...inherited.data.limits,promptCharacters:7000,mediaInputs:12,referenceSelections:12,referenceBytes:45_000_000,rateLimits:mcpRateLimitConfig()}}};
    }
    case 'mcp_list_generation_models':{
      const value=await catalog(actor,input.projectId,input.outputKind);
      let models=(value.models as any[]).filter(model=>!input.source||model.source===input.source);
      if(input.availableOnly)models=models.filter(model=>model.status.available);
      models.sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
      const fingerprint=digestV2(models.map(model=>({id:model.id,version:model.version,providerVersion:model.providerVersion,status:model.status})));
      const scope=cursorScopeV2({userId:actor.id,projectId:input.projectId,outputKind:input.outputKind??null,source:input.source??null,availableOnly:input.availableOnly??false});
      const offset=input.cursor?readModelCursorV2(input.cursor,scope,fingerprint):0;
      const limit=input.limit??20;
      return{data:{projectId:input.projectId,catalogFingerprint:fingerprint,items:models.slice(offset,offset+limit).map(modelSummary),nextCursor:offset+limit<models.length?modelCursorV2(scope,fingerprint,offset+limit):null}};
    }
    case 'mcp_get_generation_model':{
      const models=(await catalog(actor,input.projectId)).models as any[];
      const model=models.find(item=>item.id===input.modelId);
      requireCondition(model,404,'NOT_FOUND','模型不存在或没有访问权限。');
      requireCondition(input.expectedModelVersion===undefined||input.expectedModelVersion===Number(model.version),409,'MODEL_CHANGED','模型版本已变化。');
      requireCondition(input.expectedProviderVersion===undefined||input.expectedProviderVersion===Number(model.providerVersion),409,'MODEL_CHANGED','供应商版本已变化。');
      return{data:{projectId:input.projectId,model:modelSummary(model),capability:capability(model)}};
    }
    case 'mcp_get_workshop':{
      const {rows:[project]}=await database().query('SELECT revision FROM projects WHERE id=$1 AND owner_id=$2',[input.projectId,actor.id]);
      requireCondition(project,404,'NOT_FOUND','项目不存在或没有访问权限。');
      const [catalogValue,rtResult,countResult]=await Promise.all([
        catalog(actor,input.projectId),runtime(),database().query(`SELECT
          count(*) FILTER (WHERE ${activeGenerationPredicate()}) active,
          count(*) FILTER (WHERE r.status='pending' AND j.id IS NULL) pending_confirmation,
          count(*) FILTER (WHERE j.status IN ('queued','preparing','submitting','running','ingesting')) active_state,
          count(*) FILTER (WHERE j.status='succeeded' AND a.status='ready' AND a.archived_at IS NULL) succeeded,
          count(*) FILTER (WHERE j.status='failed') failed,
          count(*) FILTER (WHERE j.status='cancelled' OR r.status='cancelled' AND j.id IS NULL) cancelled,
          count(*) FILTER (WHERE j.status IN ('submit_unknown','cancel_requested') OR r.status='submitted' AND j.id IS NULL OR j.status='succeeded' AND (a.id IS NULL OR a.status<>'ready' OR a.archived_at IS NOT NULL)) needs_attention,
          count(*) FILTER (WHERE r.status IN ('superseded','expired')) inactive
          FROM generation_requests r LEFT JOIN generation_jobs j ON j.request_id=r.id AND j.request_version=r.version LEFT JOIN assets a ON a.id=j.result_asset_id
          WHERE r.project_id=$1`,[input.projectId]),
      ]);
      const models=catalogValue.models as any[],counts=countResult.rows[0]??{};
      const active=Number(counts.active??0),origin=baseUrl();
      return{data:{projectId:input.projectId,projectRevision:Number(project.revision),observedAt:new Date().toISOString(),runtime:{imageEnabled:rtResult.config.imageEnabled,videoEnabled:rtResult.config.videoEnabled,workerOnline:rtResult.online,emergencyStopped:rtResult.emergencyStopped,maxConcurrent:rtResult.config.maxConcurrent,activeJobCount:active,availableSlots:Math.max(0,rtResult.config.maxConcurrent-active)},modelSummary:{image:{availableCount:models.filter(m=>m.outputKind==='image'&&m.status.available).length,defaultModelId:models.find(m=>m.outputKind==='image'&&m.isDefault)?.id??null},video:{availableCount:models.filter(m=>m.outputKind==='video'&&m.status.available).length,defaultModelId:models.find(m=>m.outputKind==='video'&&m.isDefault)?.id??null}},counts:{pending_confirmation:Number(counts.pending_confirmation??0),active:Number(counts.active_state??0),succeeded:Number(counts.succeeded??0),failed:Number(counts.failed??0),cancelled:Number(counts.cancelled??0),needs_attention:Number(counts.needs_attention??0),inactive:Number(counts.inactive??0)},links:{workshop:`${origin}/?project=${input.projectId}#workshop`,history:`${origin}/?project=${input.projectId}#workshop`,assets:`${origin}/?project=${input.projectId}#media`,models:`${origin}/?project=${input.projectId}#models`}}};
    }
    case 'mcp_get_proposal':{
      const {rows:[row]}=await database().query('SELECT * FROM mcp_proposals WHERE id=$1 AND user_id=$2',[input.proposalId,actor.id]);
      requireCondition(row,404,'NOT_FOUND','提案不存在。');
      return{data:row.kind==='generation_submit'&&Number(row.contract_version)===2?generationProposalView(row,row.payload):await getProposal(actor,input.proposalId)};
    }
    case 'mcp_list_proposals':return{data:await listProposalsV2(actor,input)};
    case 'mcp_estimate_generation':{
      const current=await generationPreflight(actor,input);
      return{data:{projectId:input.projectId,normalizedInput:current.normalizedInput,canPrepare:!!current.preflight,preflight:current.preflight,consumption:current.consumption,issues:current.issue?[current.issue]:[],providerCallStarted:false}};
    }
    case 'mcp_prepare_generation':{
      const current=await generationPreflight(actor,input.input);
      requireCondition(current.preflight&&current.inputHash&&current.dependencyHash&&current.estimateHash,409,'PREFLIGHT_FAILED','生成输入未通过预检。');
      assertExpectedPreflight(actor,input.input.projectId,input.expectedPreflight,current as any);
      return{data:await prepareOrRevise(actor,name,input,current,context.traceId)};
    }
    case 'mcp_revise_generation':{
      requireCondition(input.input.projectId===input.projectId,400,'INVALID_ARGUMENT','input.projectId 必须与外层 projectId 一致。');
      const current=await generationPreflight(actor,input.input);
      requireCondition(current.preflight&&current.inputHash&&current.dependencyHash&&current.estimateHash,409,'PREFLIGHT_FAILED','生成输入未通过预检。');
      assertExpectedPreflight(actor,input.projectId,input.expectedPreflight,current as any);
      return{data:await prepareOrRevise(actor,name,input,current,context.traceId)};
    }
    case 'mcp_get_generation':{
      const rows=await generationRows(actor,input.projectId);
      const row=input.jobId?rows.find((item:any)=>item.job_id===input.jobId):rows.find((item:any)=>item.id===input.requestId&&Number(item.version)===input.version);
      requireCondition(row,404,'NOT_FOUND','生成请求或任务不存在。');
      return{data:generationProjection(row)};
    }
    case 'mcp_list_generations':{
      const scope=cursorScopeV2({userId:actor.id,projectId:input.projectId,outputKind:input.outputKind??null,source:input.source??null,state:input.state??null,requestId:input.requestId??null});
      const after=input.cursor?readGenerationCursorV2(input.cursor,scope):undefined;
      const limit=input.limit??20,rawRows=await generationRows(actor,input.projectId,{outputKind:input.outputKind,source:input.source,state:input.state,requestId:input.requestId,after,limit:limit+1});
      const entries=rawRows.map((row:any)=>({row,item:generationProjection(row)})),page=entries.slice(0,limit);
      const summaries=page.map(({row,item}:any)=>({requestId:item.requestId,version:item.version,latestVersion:item.latestVersion,outputKind:item.input?.outputKind??row.request_snapshot?.outputKind??'video',source:item.source,requestStatus:item.requestStatus,state:item.state,jobId:item.job?.id??null,jobStatus:item.job?.status??null,proposalId:item.proposalId,proposalStatus:item.proposalStatus,summary:(item.input?.prompt??row.request_snapshot?.prompt??'历史生成请求').slice(0,500),createdAt:new Date(row.created_at).toISOString(),resultAssetIds:item.results.map((asset:any)=>asset.assetId),historyUrl:item.historyUrl}));
      const last=page.at(-1);
      return{data:{projectId:input.projectId,items:summaries,nextCursor:rawRows.length>limit&&last?generationCursorV2(scope,{createdAt:new Date(last.row.created_at).toISOString(),requestId:last.item.requestId,version:last.item.version}):null}};
    }
    case 'mcp_cancel_generation':{
      const response=await idempotentDirect(actor,name,input.idempotencyKey,input,async()=>{
        if(input.target.kind==='request'){
          const cancelled:any=await cancelGenerationRequest(actor,input.projectId,{commandId:input.idempotencyKey,requestId:input.target.requestId,version:input.target.version});
          return{projectId:input.projectId,requestId:cancelled.id,version:Number(cancelled.version),jobId:null,status:'cancelled' as const,providerCancellationRequested:false,newProviderCallStarted:false};
        }
        const cancelled:any=await cancelGenerationJob(actor,input.projectId,{commandId:input.idempotencyKey,jobId:input.target.jobId});
        const {rows:[job]}=await database().query('SELECT request_id,request_version FROM generation_jobs WHERE id=$1 AND project_id=$2',[input.target.jobId,input.projectId]);
        requireCondition(job,404,'NOT_FOUND','生成任务不存在。');
        return{projectId:input.projectId,requestId:job.request_id,version:Number(job.request_version),jobId:cancelled.jobId,status:'cancelled' as const,providerCancellationRequested:false,newProviderCallStarted:false};
      },2);
      return{data:response};
    }
    case 'mcp_retry_generation_ingest':{
      const response=await idempotentDirect(actor,name,input.idempotencyKey,input,async()=>{
        const retried:any=await retryGenerationIngest(actor,input.projectId,{commandId:input.idempotencyKey,jobId:input.jobId});
        return{projectId:input.projectId,jobId:retried.jobId,status:'ingesting' as const,reusedResult:true,newProviderCallStarted:false};
      },2);
      return{data:response};
    }
    case 'mcp_get_version':{
      const inherited=await callMcpTool(actor,name,input);
      const value=inherited.data as any,projectedVersion=versionProjection(value.version),versionStatus=projectedVersion.status,buildStatus=value.build?.status;
      const deliveryState=buildStatus==='queued'?'build_queued':buildStatus==='building'?'building':buildStatus==='ready'||versionStatus==='ready'?'ready':buildStatus==='failed'?'failed':'frozen_private';
      const nextAction=deliveryState==='build_queued'||deliveryState==='building'?'poll':deliveryState==='failed'?'review_build_failure':'none';
      return{data:{...value,version:projectedVersion,build:value.build?{generation:Number(value.build.generation),status:value.build.status,errorCode:value.build.errorCode??null,canRetry:!!value.build.canRetry}:null,delivery:{deliveryState,nextAction},pollAfterMs:deliveryState==='build_queued'||deliveryState==='building'?5000:null}};
    }
    case 'mcp_freeze_version':{
      const inherited=await callMcpTool(actor,name,input);
      return{data:{...inherited.data,version:versionProjection(inherited.data.version)}};
    }
    case 'mcp_list_versions':{
      const inherited=await callMcpTool(actor,name,input);
      return{data:{...inherited.data,items:inherited.data.items.map(versionProjection)}};
    }
    case 'mcp_apply_proposal':return{data:await applyProposal(actor,input.proposalId,input.expectedPayloadHash,'2')};
    default:
      return callMcpTool(actor,name as Parameters<typeof callMcpTool>[1],input);
  }
}

export function envelopeV2(data:any,traceId:string,warnings:any[]=[]){return{ok:true,data,warnings,meta:{apiVersion:'2' as const,traceId}};}
