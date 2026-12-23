import {randomUUID} from 'node:crypto';
import {database,transaction} from '../db';
import {AppError,requireCondition} from '../errors';

type Bucket='read'|'write'|'media';
const writeTools=new Set([
  'mcp_put_interaction_package','mcp_create_upload','mcp_create_project_proposal','mcp_create_edit_proposal','mcp_create_asset_proposal','mcp_create_history_proposal',
  'mcp_apply_proposal','mcp_cancel_proposal','mcp_prepare_generation','mcp_revise_generation','mcp_cancel_generation',
  'mcp_retry_generation_ingest','mcp_freeze_version','mcp_create_publication_proposal','mcp_export_project',
]);
function configured(name:string,fallback:number){const value=Number(process.env[name]??fallback);requireCondition(Number.isSafeInteger(value)&&value>0&&value<=10_000,503,'INVALID_MCP_RATE_LIMIT','MCP 限流配置无效。');return value;}
export function mcpRateLimitConfig(){return{readPerMinute:configured('MCP_READ_RATE_LIMIT',60),writePerMinute:configured('MCP_WRITE_RATE_LIMIT',10),mediaPerMinute:configured('MCP_MEDIA_RATE_LIMIT',6),mediaConcurrent:configured('MCP_MEDIA_CONCURRENT',2)};}

export async function acquireMcpLimit(userId:string,tool:string):Promise<()=>Promise<void>>{
  const bucket:Bucket=tool==='mcp_inspect_asset'?'media':writeTools.has(tool)?'write':'read',config=mcpRateLimitConfig();
  const limit=bucket==='media'?config.mediaPerMinute:bucket==='write'?config.writePerMinute:config.readPerMinute;
  const leaseId=await transaction(async client=>{
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`mcp-rate:${userId}:${bucket}`]);
    await client.query('INSERT INTO mcp_rate_windows(user_id,bucket) VALUES($1,$2) ON CONFLICT(user_id,bucket) DO NOTHING',[userId,bucket]);
    const {rows:[window]}=await client.query('SELECT window_started,request_count FROM mcp_rate_windows WHERE user_id=$1 AND bucket=$2 FOR UPDATE',[userId,bucket]);
    const expired=new Date(window.window_started).getTime()<=Date.now()-60_000;
    const count=expired?0:Number(window.request_count),started=expired?Date.now():new Date(window.window_started).getTime();
    if(count>=limit)throw new AppError(429,'RATE_LIMITED','调用过于频繁，请稍后按原请求重试。',undefined,'retry_same_request',Math.max(1,60_000-(Date.now()-started)));
    let id:string|null=null;
    if(bucket==='media'){
      await client.query('DELETE FROM mcp_media_leases WHERE user_id=$1 AND expires_at<=now()',[userId]);
      const active=Number((await client.query('SELECT count(*) n FROM mcp_media_leases WHERE user_id=$1 AND expires_at>now()',[userId])).rows[0].n);
      if(active>=config.mediaConcurrent)throw new AppError(429,'RATE_LIMITED','媒体查看并发已达上限，请稍后重试。',undefined,'retry_same_request',1000);
      id=randomUUID();await client.query("INSERT INTO mcp_media_leases(id,user_id,expires_at) VALUES($1,$2,now()+interval '3 minutes')",[id,userId]);
    }
    await client.query('UPDATE mcp_rate_windows SET window_started=CASE WHEN $3 THEN now() ELSE window_started END,request_count=$4,updated_at=now() WHERE user_id=$1 AND bucket=$2',[userId,bucket,expired,count+1]);
    return id;
  });
  return async()=>{if(leaseId)await database().query('DELETE FROM mcp_media_leases WHERE id=$1 AND user_id=$2',[leaseId,userId]).catch(error=>console.error('mcp_media_lease_release_failed',error instanceof Error?error.name:'unknown'));};
}
