import {z} from 'zod';
import {authenticateMcp,checkMcpRequest} from '@/server/mcp/auth';
import {publicError,requireCondition} from '@/server/errors';
import {database} from '@/server/db';
import {getMedia} from '@/server/storage';
import {projectArchiveDownloadName,projectArchiveFormat} from '@/shared/project-archive';
export const runtime='nodejs';export const dynamic='force-dynamic';
async function handle(request:Request,{params}:{params:Promise<{exportId:string}>},head=false){
  try{
    checkMcpRequest(request);
    const actor=await authenticateMcp(request),{exportId}=await params;
    requireCondition(z.uuid().safeParse(exportId).success,404,'NOT_FOUND','导出不存在。');
    const {rows:[row]}=await database().query(
      "SELECT e.* FROM mcp_exports e JOIN mcp_requests r ON r.id=e.request_id WHERE e.id=$1 AND e.user_id=$2 AND r.response->>'format'=$3",
      [exportId,actor.id,projectArchiveFormat],
    );
    requireCondition(row,404,'NOT_FOUND','导出不存在。');
    requireCondition(new Date(row.expires_at).getTime()>Date.now(),410,'EXPORT_EXPIRED','导出已过期。');
    const headers={'Content-Type':'application/zip','Content-Length':String(row.bytes),'Content-Disposition':`attachment; filename="${projectArchiveDownloadName}"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
    if(head)return new Response(null,{headers});
    const object=await getMedia(row.storage_key);
    requireCondition(object.Body,409,'TEMPORARY_UNAVAILABLE','导出文件暂不可读取。');
    return new Response(object.Body.transformToWebStream(),{headers});
  }catch(error){return publicError(error);}
}
export async function GET(request:Request,context:{params:Promise<{exportId:string}>}){return handle(request,context);}
export async function HEAD(request:Request,context:{params:Promise<{exportId:string}>}){return handle(request,context,true);}
