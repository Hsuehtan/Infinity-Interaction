import {database} from '../db';

type AuditInput={apiVersion:'1'|'2';traceId:string;userId:string;tool:string;durationMs:number;outcome:'success'|'error';replayed:boolean;data?:any;errorCode?:string};

export async function detectMcpReplay(userId:string,tool:string,input:any){
  if(input?.idempotencyKey)return !!(await database().query('SELECT 1 FROM mcp_requests WHERE user_id=$1 AND idempotency_key=$2',[userId,input.idempotencyKey])).rowCount;
  if(tool==='mcp_apply_proposal'&&input?.proposalId)return !!(await database().query("SELECT 1 FROM mcp_proposals WHERE user_id=$1 AND id=$2 AND status='applied'",[userId,input.proposalId])).rowCount;
  if(tool==='mcp_cancel_proposal'&&input?.proposalId)return !!(await database().query("SELECT 1 FROM mcp_proposals WHERE user_id=$1 AND id=$2 AND status='cancelled'",[userId,input.proposalId])).rowCount;
  return false;
}

export function writeMcpAudit(input:AuditInput){
  const value=input.data??{},result=value.result??{},proposal=value.proposal??{};
  const record={
    event:'mcp_tool',apiVersion:input.apiVersion,traceId:input.traceId,userId:input.userId,source:'mcp',tool:input.tool,
    outcome:input.outcome,durationMs:input.durationMs,errorCode:input.errorCode??null,replayed:input.replayed,
    projectId:value.projectId??result.projectId??null,
    requestId:value.requestId??result.requestId??value.generation?.requestId??null,
    requestVersion:value.version??result.requestVersion??value.generation?.version??null,
    proposalId:value.proposalId??proposal.id??(value.kind&&value.id?value.id:null),
    jobId:value.jobId??result.jobId??value.job?.id??null,
    status:value.status??value.requestStatus??value.state??result.status??result.jobStatus??null,
  };
  console.info(JSON.stringify(record));
}
