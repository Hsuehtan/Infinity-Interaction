import {createHash,randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {database,transaction} from '../db';
import {AppError,requireCondition} from '../errors';
import type {Actor} from '../auth';
import type {McpActor} from './auth';
import {compileEdit} from './compile';
import {executeCommand} from '../projects';
import {updateAsset} from '../assets';
import {confirmCurrentGenerationRequest} from '../generation/confirm';
import {requestBuild} from '../publishing/build-requests';
import {blankDocument} from '../../app/infinite/model';
import {readAsset} from '../assets';
import {confirmGenericInTransaction,validateGenericRequestInTransaction} from '../models/generic/generation';

export type ProposalKind='create_project'|'edit_project'|'asset_edit'|'history'|'generation_submit'|'publish_version';
export const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)])):value;
export const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const reviewUrl=(id:string)=>`${process.env.APP_ORIGIN}/?proposal=${encodeURIComponent(id)}#agent-review`;
export const resultIdentity=(result:any)=>result&&typeof result==='object'?Object.fromEntries(['kind','projectId','revision','commandId','assetId','assetVersion','archived','requestId','requestVersion','jobId','jobStatus','versionId','buildGeneration','status','webUrl'].filter(k=>result[k]!==undefined).map(k=>[k,result[k]])):null;

export function proposalView(row:any){
  const expired=['pending','approved'].includes(row.status)&&new Date(row.expires_at).getTime()<=Date.now();
  const status=expired?'expired':row.status;
  return {id:row.id,contractVersion:Number(row.contract_version??1),kind:row.kind,projectId:row.project_id,status,baseRevision:row.base_revision,payloadHash:row.payload_hash,summary:row.summary,changes:row.changes,idMap:row.id_map,validation:{...row.validation,canApply:['pending','approved'].includes(status)&&row.validation.canApprove!==false},approval:row.approved_at?{approvedAt:new Date(row.approved_at).toISOString(),payloadHash:row.payload_hash}:null,reviewUrl:reviewUrl(row.id),expiresAt:new Date(row.expires_at).toISOString(),result:row.result,reason:row.reason,createdAt:row.created_at?new Date(row.created_at).toISOString():undefined};
}

async function existingRequest(client:PoolClient,actor:McpActor,key:string,tool:string,hash:string){
  const {rows:[row]}=await client.query('SELECT * FROM mcp_requests WHERE user_id=$1 AND idempotency_key=$2 FOR UPDATE',[actor.id,key]);
  if(row)requireCondition(row.tool_name===tool&&row.request_hash===hash,409,'IDEMPOTENCY_CONFLICT','幂等键已用于其他工具或内容。');
  return row;
}

export async function idempotentDirect<T>(actor:McpActor,tool:string,key:string,input:unknown,run:(client:PoolClient,requestId:string)=>Promise<T>,apiVersion:1|2=1):Promise<T>{
  const hash=digest(apiVersion===1?{tool,input}:{apiVersion:'2',tool,input});
  return transaction(async client=>{
    const prior=await existingRequest(client,actor,key,tool,hash);if(prior?.status==='complete')return prior.response as T;requireCondition(!prior,409,'REQUEST_IN_PROGRESS','相同请求正在执行。');
    const id=randomUUID();await client.query("INSERT INTO mcp_requests(id,user_id,token_id,idempotency_key,tool_name,request_hash,status,api_version) VALUES($1,$2,$3,$4,$5,$6,'running',$7)",[id,actor.id,actor.tokenId,key,tool,hash,apiVersion]);
    const response=await run(client,id);await client.query("UPDATE mcp_requests SET status='complete',response=$2,updated_at=now() WHERE id=$1",[id,response]);return response;
  });
}

export async function createProposal(actor:McpActor,tool:string,key:string,kind:ProposalKind,projectId:string|null,baseRevision:number|null,summary:string,payload:any,options:{requestInput?:unknown;changes?:unknown[];idMap?:Record<string,string>;validation?:unknown;dependencies?:unknown}={}){
  const requestHash=digest({tool,input:options.requestInput??payload}),payloadHash=digest(payload);
  return transaction(async client=>{
    if(options.requestInput)await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[actor.id+':'+key]);
    const prior=await existingRequest(client,actor,key,tool,requestHash);
    if(prior){const {rows:[proposal]}=await client.query('SELECT * FROM mcp_proposals WHERE request_id=$1',[prior.id]);requireCondition(proposal,500,'INTERNAL_ERROR','提案账本不完整。');return proposalView(proposal);}
    if(projectId){const {rows:[project]}=await client.query('SELECT revision FROM projects WHERE id=$1 AND owner_id=$2 FOR SHARE',[projectId,actor.id]);requireCondition(project,404,'NOT_FOUND','项目不存在或没有访问权限。');if(baseRevision!==null)requireCondition(project.revision===baseRevision,409,'REVISION_CONFLICT','项目已更新，请重读后准备提案。');}
    const requestId=randomUUID(),id=randomUUID();await client.query("INSERT INTO mcp_requests(id,user_id,token_id,idempotency_key,tool_name,request_hash,status) VALUES($1,$2,$3,$4,$5,$6,'complete')",[requestId,actor.id,actor.tokenId,key,tool,requestHash]);
    const generation=kind==='generation_submit'?{id:payload.requestId,version:Number(payload.version)}:null;
    const {rows:[row]}=await client.query(`INSERT INTO mcp_proposals(id,user_id,token_id,request_id,kind,project_id,base_revision,payload,payload_hash,id_map,changes,validation,dependencies,summary,generation_request_id,generation_request_version)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,[id,actor.id,actor.tokenId,requestId,kind,projectId,baseRevision,JSON.stringify(payload),payloadHash,JSON.stringify(options.idMap??{}),JSON.stringify(options.changes??[]),JSON.stringify(options.validation??{canApprove:true,issues:[]}),JSON.stringify(options.dependencies??{}),summary,generation?.id??null,generation?.version??null]);
    const response=proposalView(row);await client.query('UPDATE mcp_requests SET response=$2 WHERE id=$1',[requestId,response]);return response;
  });
}

export async function createEditProposal(actor:McpActor,input:any){
  // Replay before compilation. Compilation allocates random track, edge and clip IDs.
  const replay=await transaction(async client=>{
    const tool='mcp_create_edit_proposal';
    const prior=await existingRequest(client,actor,input.idempotencyKey,tool,digest({tool,input}));
    if(!prior)return null;
    const {rows:[row]}=await client.query('SELECT * FROM mcp_proposals WHERE request_id=$1',[prior.id]);
    requireCondition(row,500,'INTERNAL_ERROR','提案账本不完整。');
    return proposalView(row);
  });
  if(replay)return replay;
  const compiled=await transaction(async client=>{const {rows:[project]}=await client.query('SELECT revision,document FROM projects WHERE id=$1 AND owner_id=$2 FOR SHARE',[input.projectId,actor.id]);requireCondition(project,404,'NOT_FOUND','项目不存在或没有访问权限。');requireCondition(project.revision===input.baseRevision,409,'REVISION_CONFLICT','项目已更新，请重读后准备提案。');return compileEdit(client,input.projectId,project.document,input.operations);});
  return createProposal(actor,'mcp_create_edit_proposal',input.idempotencyKey,'edit_project',input.projectId,input.baseRevision,input.summary,{projectId:input.projectId,baseRevision:input.baseRevision,externalOperations:input.operations,operations:compiled.operations}, {requestInput:input,idMap:compiled.idMap,changes:compiled.changes,dependencies:{previewHash:digest(compiled.preview)}});
}

async function ownedProposal(actor:Actor,id:string,lock=false){const {rows:[row]}=await database().query(`SELECT * FROM mcp_proposals WHERE id=$1 AND user_id=$2${lock?' FOR UPDATE':''}`,[id,actor.id]);requireCondition(row,404,'NOT_FOUND','提案不存在。');return row;}
export async function getProposal(actor:Actor,id:string){return proposalView(await ownedProposal(actor,id));}
export async function getProposalForReview(actor:Actor,id:string){const row=await ownedProposal(actor,id);return{...proposalView(row),payload:row.payload,dependencies:row.dependencies,compilerVersion:row.compiler_version};}
export async function listProposals(actor:Actor,input:any){const values:any[]=[actor.id];let sql='SELECT * FROM mcp_proposals WHERE user_id=$1';for(const [column,value]of [['project_id',input.projectId],['status',input.status],['kind',input.kind],['contract_version',input.contractVersion]] as const)if(value!==undefined){values.push(value);sql+=` AND ${column}=$${values.length}`;}values.push(input.limit??20);sql+=` ORDER BY created_at DESC,id DESC LIMIT $${values.length}`;const rows=(await database().query(sql,values)).rows;return{items:rows.map((r:any)=>{const p=proposalView(r);return{id:p.id,contractVersion:p.contractVersion,kind:p.kind,projectId:p.projectId,status:p.status,summary:p.summary,createdAt:p.createdAt,expiresAt:p.expiresAt,reviewUrl:p.reviewUrl,generation:r.kind==='generation_submit'?{requestId:r.generation_request_id,version:Number(r.generation_request_version)}:null,result:resultIdentity(p.result)};}),nextCursor:null};}

export async function listPendingGenerationProposals(actor:Actor,projectId:string){
  const {rows}=await database().query(`SELECT p.*,r.request_snapshot,r.estimate,r.connection_version,r.execution_snapshot
    FROM mcp_proposals p JOIN generation_requests r ON r.id=p.generation_request_id AND r.version=p.generation_request_version AND r.project_id=p.project_id
    WHERE p.user_id=$1 AND p.project_id=$2 AND p.kind='generation_submit' AND p.contract_version=2 AND p.status IN ('pending','approved')
    ORDER BY p.created_at DESC,p.id DESC LIMIT 20`,[actor.id,projectId]);
  return{projectId,items:rows.map(row=>({proposalId:row.id,expectedPayloadHash:row.payload_hash,status:row.status,summary:row.summary,expiresAt:new Date(row.expires_at).toISOString(),generation:{requestId:row.generation_request_id,version:Number(row.generation_request_version),modelId:row.request_snapshot.modelId,modelVersion:Number(row.connection_version),providerVersion:Number(row.execution_snapshot?.providerVersion??0),outputKind:row.request_snapshot.outputKind,prompt:row.request_snapshot.prompt,parameters:row.request_snapshot.parameters,media:row.request_snapshot.media,consumption:row.estimate?.mode==='estimate_only'?{mode:'estimate_only',exactMicroYuan:Number(row.estimate.exactMicroYuan)}:{mode:'none'}}}))};
}

export async function cancelProposal(actor:McpActor,id:string,hash:string){return transaction(async client=>{await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[id]);const {rows:[row]}=await client.query('SELECT * FROM mcp_proposals WHERE id=$1 AND user_id=$2 FOR UPDATE',[id,actor.id]);requireCondition(row,404,'NOT_FOUND','提案不存在。');requireCondition(row.payload_hash===hash,409,'PAYLOAD_MISMATCH','提案内容哈希不一致。');if(row.status==='cancelled')return{id,status:'cancelled' as const};requireCondition(['pending','approved'].includes(row.status),409,'PROPOSAL_STATE_CONFLICT','提案当前状态不能撤回。');await client.query("UPDATE mcp_proposals SET status='cancelled',updated_at=now() WHERE id=$1",[id]);if(row.kind==='generation_submit'&&row.generation_request_id)await client.query("UPDATE generation_requests SET status='cancelled',updated_at=now() WHERE id=$1 AND version=$2 AND status='pending'",[row.generation_request_id,row.generation_request_version]);return{id,status:'cancelled' as const};});}

export async function approveProposal(actor:Actor,id:string,hash:string,apply=false,confirmedInteractionIds?:string[]){
  const proposal=await transaction(async client=>{await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[id]);const {rows:[row]}=await client.query('SELECT * FROM mcp_proposals WHERE id=$1 AND user_id=$2 FOR UPDATE',[id,actor.id]);requireCondition(row,404,'NOT_FOUND','提案不存在。');requireCondition(row.payload_hash===hash,409,'PAYLOAD_MISMATCH','提案内容哈希不一致。');requireCondition(new Date(row.expires_at).getTime()>Date.now(),409,'PROPOSAL_EXPIRED','提案已过期。');requireCondition(['pending','approved'].includes(row.status),409,'PROPOSAL_STATE_CONFLICT','提案当前状态不能批准。');const reviews=(row.payload.externalOperations??[]).filter((op:any)=>op.type==='interaction.review').map((op:any)=>op.interactionId);requireCondition(reviews.every((value:string)=>confirmedInteractionIds?.includes(value)),409,'REVIEW_REQUIRED','互动复核需要逐项明确确认。');const {rows:[next]}=await client.query("UPDATE mcp_proposals SET status='approved',approved_by=$2,approved_at=COALESCE(approved_at,now()),updated_at=now() WHERE id=$1 RETURNING *",[id,actor.id]);return next;});
  return apply?applyProposal({...actor,tokenId:proposal.token_id},id,hash,'web'):proposalView(proposal);
}
export async function rejectProposal(actor:Actor,id:string,hash:string){return transaction(async client=>{await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[id]);const {rows:[row]}=await client.query('SELECT * FROM mcp_proposals WHERE id=$1 AND user_id=$2 FOR UPDATE',[id,actor.id]);requireCondition(row,404,'NOT_FOUND','提案不存在。');requireCondition(row.payload_hash===hash,409,'PAYLOAD_MISMATCH','提案内容哈希不一致。');requireCondition(row.status==='pending',409,'PROPOSAL_STATE_CONFLICT','提案当前状态不能拒绝。');const {rows:[next]}=await client.query("UPDATE mcp_proposals SET status='rejected',reason='{\"code\":\"USER_REJECTED\",\"message\":\"作者已拒绝。\"}',updated_at=now() WHERE id=$1 RETURNING *",[id]);return proposalView(next);});}

export async function approveGenerationBatch(actor:Actor,input:{commandId:string;projectId:string;proposals:Array<{proposalId:string;expectedPayloadHash:string}>}){
  const requestHash=digest(input);
  return transaction(async client=>{
    const {rows:[prior]}=await client.query('SELECT request_hash,response FROM mcp_generation_approval_batches WHERE user_id=$1 AND command_id=$2 FOR UPDATE',[actor.id,input.commandId]);
    if(prior){requireCondition(prior.request_hash===requestHash,409,'IDEMPOTENCY_CONFLICT','批量批准标识已用于其他内容。');return prior.response;}
    requireCondition(new Set(input.proposals.map(item=>item.proposalId)).size===input.proposals.length,400,'INVALID_ARGUMENT','批量批准不能包含重复提案。');
    const ids=[...input.proposals.map(item=>item.proposalId)].sort();
    const {rows}=await client.query('SELECT * FROM mcp_proposals WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[ids]);
    const issues:Array<{proposalId:string;code:string;message:string}>=[];
    for(const item of input.proposals){
      const row=rows.find(value=>value.id===item.proposalId);
      try{
        requireCondition(row&&row.user_id===actor.id&&row.project_id===input.projectId,404,'NOT_FOUND','提案不存在。');
        requireCondition(row.kind==='generation_submit'&&row.contract_version===2&&row.compiler_version===2,409,'API_VERSION_MISMATCH','仅支持 V2 生成提案。');
        requireCondition(row.payload_hash===item.expectedPayloadHash,409,'PAYLOAD_MISMATCH','提案内容哈希不一致。');
        requireCondition(['pending','approved'].includes(row.status),409,'PROPOSAL_STATE_CONFLICT','提案当前状态不能批准。');
        requireCondition(new Date(row.expires_at).getTime()>Date.now(),409,'PROPOSAL_EXPIRED','提案已过期。');
        const {rows:[token]}=await client.query('SELECT revoked_at,expires_at FROM mcp_tokens WHERE id=$1 FOR SHARE',[row.token_id]);
        requireCondition(token&&!token.revoked_at&&new Date(token.expires_at).getTime()>Date.now(),409,'PROPOSAL_INVALIDATED','发起连接已失效。');
        await validateGenericRequestInTransaction(client,actor,input.projectId,row.payload.requestId,Number(row.payload.version));
      }catch(error){const known=error instanceof AppError?error:new AppError(409,'BATCH_ITEM_INVALID','提案无法批准。');issues.push({proposalId:item.proposalId,code:known.code,message:known.message});}
    }
    if(issues.length)throw new AppError(409,'BATCH_APPROVAL_BLOCKED','批量批准包含不可批准的生成提案。',{issues});
    await client.query("UPDATE mcp_proposals SET status='approved',approved_by=$2,approved_at=COALESCE(approved_at,now()),updated_at=now() WHERE id=ANY($1::uuid[])",[ids,actor.id]);
    const response={batchId:randomUUID(),projectId:input.projectId,items:input.proposals.map(item=>({proposalId:item.proposalId,status:'approved' as const})),submittedJobs:0 as const};
    await client.query('INSERT INTO mcp_generation_approval_batches(id,user_id,command_id,project_id,request_hash,response) VALUES($1,$2,$3,$4,$5,$6)',[response.batchId,actor.id,input.commandId,input.projectId,requestHash,response]);
    return response;
  });
}

async function applyV2GenerationProposal(actor:McpActor,id:string,expectedHash:string){
  return transaction(async client=>{
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[id]);
    const {rows:[row]}=await client.query('SELECT * FROM mcp_proposals WHERE id=$1 AND user_id=$2 FOR UPDATE',[id,actor.id]);
    requireCondition(row,404,'NOT_FOUND','提案不存在。');
    requireCondition(row.payload_hash===expectedHash,409,'PAYLOAD_MISMATCH','提案内容哈希不一致。');
    if(row.status==='applied')return{proposalId:id,status:'applied' as const,result:row.result};
    requireCondition(row.token_id===actor.tokenId,409,'PROPOSAL_INVALIDATED','只有发起连接可以执行提案。');
    
    requireCondition(['pending','approved'].includes(row.status),409,'PROPOSAL_STATE_CONFLICT','提案当前状态不能执行。');requireCondition(row.validation?.canApprove!==false,409,'PROPOSAL_INVALID','提案校验未通过。');
    requireCondition(new Date(row.expires_at).getTime()>Date.now(),409,'PROPOSAL_EXPIRED','提案已过期。');
    const {rows:[token]}=await client.query('SELECT revoked_at,expires_at FROM mcp_tokens WHERE id=$1 FOR SHARE',[row.token_id]);
    requireCondition(token&&!token.revoked_at&&new Date(token.expires_at).getTime()>Date.now(),409,'PROPOSAL_INVALIDATED','发起连接已失效。');
    const p=row.payload;
    requireCondition(p.contractVersion===2,409,'API_VERSION_MISMATCH','该生成提案需要 MCP V2 执行器。');
    const jobId=await confirmGenericInTransaction(client,actor,row.project_id,{commandId:row.id,requestId:p.requestId,version:p.version});
    const {rows:[job]}=await client.query('SELECT status FROM generation_jobs WHERE id=$1',[jobId]);
    const result={kind:'generation_submit',projectId:row.project_id,requestId:p.requestId,requestVersion:p.version,jobId,jobStatus:job.status,historyUrl:`${process.env.APP_ORIGIN}/?project=${row.project_id}#workshop`};
    await client.query("UPDATE mcp_proposals SET status='applied',result=$2,updated_at=now() WHERE id=$1",[id,result]);
    return{proposalId:id,status:'applied' as const,result};
  });
}

export async function applyProposal(actor:McpActor,id:string,expectedHash:string,apiVersion:'1'|'2'|'web'='1'){
    const initial=await ownedProposal(actor,id);if(initial.kind==='generation_submit'&&initial.compiler_version===2){requireCondition(apiVersion!=='1',409,'API_VERSION_MISMATCH','该提案需要 MCP V2 或网页执行。');return applyV2GenerationProposal(actor,id,expectedHash);}
    const lock=await database().connect();try{await lock.query('SELECT pg_advisory_lock(hashtext($1))',[id]);const row=await ownedProposal(actor,id);requireCondition(row.payload_hash===expectedHash,409,'PAYLOAD_MISMATCH','提案内容哈希不一致。');if(row.status==='applied')return{proposalId:id,status:'applied' as const,result:row.result};requireCondition(row.token_id===actor.tokenId,409,'PROPOSAL_INVALIDATED','只有发起连接可以执行提案。');requireCondition(['pending','approved'].includes(row.status),409,'PROPOSAL_STATE_CONFLICT','提案当前状态不能执行。');requireCondition(row.validation?.canApprove!==false,409,'PROPOSAL_INVALID','提案校验未通过。');requireCondition(new Date(row.expires_at).getTime()>Date.now(),409,'PROPOSAL_EXPIRED','提案已过期。');
    const token=(await database().query('SELECT revoked_at,expires_at FROM mcp_tokens WHERE id=$1',[row.token_id])).rows[0];requireCondition(token&&!token.revoked_at&&new Date(token.expires_at).getTime()>Date.now(),409,'PROPOSAL_INVALIDATED','发起连接已失效。');
    const p=row.payload;let result:any;
    if(row.kind==='create_project'){const document=blankDocument(p.title);document.settings={ratio:p.ratio,language:p.language};await database().query('INSERT INTO projects(id,owner_id,title,document) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING',[p.projectId,actor.id,p.title,document]);const owner=await database().query('SELECT 1 FROM projects WHERE id=$1 AND owner_id=$2',[p.projectId,actor.id]);requireCondition(owner.rowCount,409,'IDEMPOTENCY_CONFLICT','预分配项目身份已被占用。');result={kind:'create_project',projectId:p.projectId,revision:0,webUrl:`${process.env.APP_ORIGIN}/?project=${p.projectId}`};}
    else if(row.kind==='edit_project'){const value=await executeCommand(actor,row.project_id,{commandId:row.id,baseRevision:row.base_revision,action:'edit',operations:p.operations});result={kind:'edit_project',projectId:row.project_id,commandId:row.id,revision:value.revision,affectedSceneIds:[...new Set(p.externalOperations.map((op:any)=>op.sceneId).filter(Boolean))],idMap:row.id_map};}
    else if(row.kind==='history'){const value=await executeCommand(actor,row.project_id,{commandId:row.id,baseRevision:row.base_revision,action:p.direction,operations:[]});result={kind:'history',projectId:row.project_id,commandId:row.id,revision:value.revision,affectedSceneIds:[],idMap:{}};}
    else if(row.kind==='asset_edit'){const current=await readAsset(actor,row.project_id,p.assetId);requireCondition(digest({name:current.name,status:current.status,archivedAt:current.archived_at?new Date(current.archived_at).toISOString():null,updatedAt:new Date(current.updated_at??current.created_at).toISOString()})===p.expectedAssetVersion,409,'PROPOSAL_STALE','素材版本已变化。');const value=await updateAsset(actor,row.project_id,p.assetId,{commandId:row.id,action:p.action,...(p.name?{name:p.name}:{})});result={kind:'asset_edit',projectId:row.project_id,assetId:p.assetId,assetVersion:digest(value.asset),archived:value.archived};}
    else if(row.kind==='generation_submit'){const job=await confirmCurrentGenerationRequest(actor,row.project_id,{commandId:row.id,requestId:p.requestId,version:p.version});result={kind:'generation_submit',projectId:row.project_id,requestId:p.requestId,requestVersion:p.version,jobId:job.id,jobStatus:job.status,historyUrl:`${process.env.APP_ORIGIN}/?project=${row.project_id}#workshop`};}
    else {const build=await requestBuild(actor,row.project_id,p.versionId,{commandId:row.id,baseGeneration:p.expectedBuildGeneration,shareScope:'unlisted'});result={kind:'publish_version',projectId:row.project_id,versionId:p.versionId,buildGeneration:build.generation,status:'building'};}
    await database().query("UPDATE mcp_proposals SET status='applied',result=$2,updated_at=now() WHERE id=$1 AND status IN ('pending','approved')",[id,result]);return{proposalId:id,status:'applied' as const,result};
  }finally{await lock.query('SELECT pg_advisory_unlock(hashtext($1))',[id]).catch(()=>{});lock.release();}
}
