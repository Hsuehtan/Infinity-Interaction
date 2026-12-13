import {z} from 'zod';
import {authenticateMcp,checkMcpRequest} from '@/server/mcp/auth';
import {publicError,requireCondition} from '@/server/errors';
import {assetContent,readAsset} from '@/server/assets';
export const runtime='nodejs';export const dynamic='force-dynamic';
async function handle(request:Request,{params}:{params:Promise<{assetId:string}>},head=false){try{checkMcpRequest(request);const actor=await authenticateMcp(request),{assetId}=await params;requireCondition(z.uuid().safeParse(assetId).success,404,'NOT_FOUND','素材不存在。');const projectId=new URL(request.url).searchParams.get('projectId')??(await readAssetByOwner(actor.id,assetId));return assetContent(actor,projectId,assetId,request.headers.get('range'),head,true);}catch(error){return publicError(error);}}
async function readAssetByOwner(userId:string,assetId:string){const {database}=await import('@/server/db');const {rows:[row]}=await database().query('SELECT a.project_id FROM assets a JOIN projects p ON p.id=a.project_id WHERE a.id=$1 AND p.owner_id=$2 AND a.archived_at IS NULL',[assetId,userId]);requireCondition(row,404,'NOT_FOUND','素材不存在。');return row.project_id as string;}
export async function GET(request:Request,context:{params:Promise<{assetId:string}>}){return handle(request,context);}
export async function HEAD(request:Request,context:{params:Promise<{assetId:string}>}){return handle(request,context,true);}
