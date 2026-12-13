import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {AppError,requireCondition} from '../../errors';

type Hashes={inputHash:string;dependencyHash:string;estimateHash:string};
export type PreflightV2=Hashes&{validUntil:string;proof:string};

function canonical(value:unknown):unknown{
  if(Array.isArray(value))return value.map(canonical);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([,item])=>item!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)]));
  return value;
}
export function hashCanonicalV2(value:unknown){return createHash('sha256').update(JSON.stringify(canonical(value)),'utf8').digest('hex');}
/** Stable pricing identity. Dynamic presentation fields must not invalidate approval. */
export function hashEstimateV2(value:any){
  return value?.mode==='none'
    ?hashCanonicalV2({mode:'none',status:'not_applicable'})
    :hashCanonicalV2({
      mode:'estimate_only',status:'ready',currency:'CNY',exactMicroYuan:Number(value?.exactMicroYuan),
      breakdown:value?.breakdown,ruleVersion:value?.ruleVersion,basis:value?.basis,
    });
}
export function assertMcpV2PreflightReady(){const value=process.env.MCP_PREFLIGHT_SIGNING_KEY;requireCondition(value&&Buffer.byteLength(value,'utf8')>=32,503,'MCP_V2_PREFLIGHT_DISABLED','MCP V2 预检签名尚未安全配置。');return value;}
function key(){return assertMcpV2PreflightReady();}
function payload(userId:string,projectId:string,fields:Hashes,validUntil:string){return JSON.stringify(canonical({version:1,userId,projectId,inputHash:fields.inputHash,dependencyHash:fields.dependencyHash,estimateHash:fields.estimateHash,validUntil}));}
function signature(userId:string,projectId:string,fields:Hashes,validUntil:string){return createHmac('sha256',key()).update(payload(userId,projectId,fields,validUntil),'utf8').digest('base64url');}

export function createPreflightV2(userId:string,projectId:string,fields:Hashes,now=Date.now(),expiresAt?:number):PreflightV2{
  const validUntil=new Date(Math.min(now+600_000,expiresAt??Number.POSITIVE_INFINITY)).toISOString();
  return{...fields,validUntil,proof:`v1.${signature(userId,projectId,fields,validUntil)}`};
}

export function verifyPreflightV2(userId:string,projectId:string,preflight:PreflightV2,now=Date.now()):Hashes{
  const expires=new Date(preflight.validUntil).getTime();
  requireCondition(Number.isFinite(expires)&&expires>=now,409,'PREFLIGHT_EXPIRED','生成预检已过期，请重新预估。');
  requireCondition(expires<=now+600_000,409,'PREFLIGHT_INVALID','生成预检有效期不正确。');
  const supplied=preflight.proof.startsWith('v1.')?preflight.proof.slice(3):'';
  const expected=signature(userId,projectId,preflight,preflight.validUntil);
  const left=Buffer.from(supplied),right=Buffer.from(expected);
  if(left.length!==right.length||!timingSafeEqual(left,right))throw new AppError(409,'PREFLIGHT_INVALID','生成预检证明无效，请重新预估。');
  return{inputHash:preflight.inputHash,dependencyHash:preflight.dependencyHash,estimateHash:preflight.estimateHash};
}
