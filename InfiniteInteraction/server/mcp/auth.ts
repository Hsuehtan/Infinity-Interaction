import { randomBytes, randomUUID } from 'node:crypto';
import { database } from '../db';
import { tokenHash, type Actor } from '../auth';
import { requireCondition } from '../errors';

export type McpActor = Actor & { tokenId:string };

function bearer(request:Request){
  const value=request.headers.get('authorization');
  requireCondition(value?.startsWith('Bearer '),401,'UNAUTHENTICATED','需要 MCP Bearer Token。');
  const token=(value as string).slice(7);
  requireCondition(/^ii_mcp_[A-Za-z0-9_-]{43}$/.test(token),401,'UNAUTHENTICATED','MCP Token 无效。');
  return token;
}

export async function authenticateMcp(request:Request):Promise<McpActor>{
  requireCondition(process.env.MCP_ENABLED==='true',503,'MCP_DISABLED','外部 Agent 接口尚未启用。');
  const raw=bearer(request);
  const {rows:[row]}=await database().query(`SELECT t.id token_id,t.expires_at,t.revoked_at,u.id,u.username
    FROM mcp_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=$1`,[tokenHash(raw)]);
  requireCondition(row,401,'UNAUTHENTICATED','MCP Token 无效。');
  requireCondition(!row.revoked_at,401,'TOKEN_REVOKED','MCP Token 已撤销。');
  requireCondition(new Date(row.expires_at).getTime()>Date.now(),401,'TOKEN_EXPIRED','MCP Token 已过期。');
  await database().query('UPDATE mcp_tokens SET last_used_at=now() WHERE id=$1',[row.token_id]);
  return {id:row.id,username:row.username,tokenId:row.token_id};
}

export function checkMcpRequest(request:Request){
  const configured=process.env.APP_ORIGIN;
  requireCondition(configured,503,'MISSING_ORIGIN','服务尚未完成安全配置。');
  const expected=new URL(configured);
  const host=request.headers.get('host');
  requireCondition(host===expected.host,403,'INVALID_HOST','请求主机不受信任。');
  const origin=request.headers.get('origin');
  if(origin)requireCondition(origin===expected.origin,403,'INVALID_ORIGIN','请求来源不受信任。');
  requireCondition(expected.protocol==='https:'||['localhost','127.0.0.1','[::1]'].includes(expected.hostname),503,'MCP_TLS_REQUIRED','MCP 仅允许 HTTPS 或本机回环地址。');
}

export async function createMcpToken(actor:Actor,input:{name?:unknown;expiresInDays?:unknown}){
  const name=typeof input.name==='string'?input.name.trim():'';
  requireCondition(name.length>=1&&name.length<=120,400,'INVALID_TOKEN_NAME','连接名称需为 1–120 个字符。');
  const days=input.expiresInDays===undefined?90:Number(input.expiresInDays);
  requireCondition(Number.isInteger(days)&&days>=1&&days<=365,400,'INVALID_TOKEN_EXPIRY','有效期需为 1–365 天。');
  const raw=`ii_mcp_${randomBytes(32).toString('base64url')}`;
  const id=randomUUID(),prefix=raw.slice(0,16);
  const {rows:[row]}=await database().query(`INSERT INTO mcp_tokens(id,user_id,name,token_prefix,token_hash,expires_at)
    VALUES($1,$2,$3,$4,$5,now()+($6||' days')::interval) RETURNING id,name,token_prefix,expires_at,created_at`,[id,actor.id,name,prefix,tokenHash(raw),String(days)]);
  return {...tokenView(row),token:raw};
}

const tokenView=(row:any)=>({id:row.id,name:row.name,prefix:row.token_prefix,expiresAt:new Date(row.expires_at).toISOString(),lastUsedAt:row.last_used_at?new Date(row.last_used_at).toISOString():null,revokedAt:row.revoked_at?new Date(row.revoked_at).toISOString():null,createdAt:new Date(row.created_at).toISOString()});
export async function listMcpTokens(actor:Actor){return (await database().query('SELECT * FROM mcp_tokens WHERE user_id=$1 ORDER BY created_at DESC',[actor.id])).rows.map(tokenView);}
export async function revokeMcpToken(actor:Actor,id:string){
  const result=await database().query('UPDATE mcp_tokens SET revoked_at=COALESCE(revoked_at,now()) WHERE id=$1 AND user_id=$2 RETURNING *',[id,actor.id]);
  requireCondition(result.rowCount,404,'TOKEN_NOT_FOUND','连接不存在。');
  await database().query("UPDATE mcp_proposals SET status='invalidated',reason='{\"code\":\"TOKEN_REVOKED\",\"message\":\"发起连接已撤销。\"}',updated_at=now() WHERE token_id=$1 AND status IN ('pending','approved')",[id]);
  return tokenView(result.rows[0]);
}
