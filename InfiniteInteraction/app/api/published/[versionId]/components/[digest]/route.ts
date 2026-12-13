import {z} from 'zod';
import {publicPackage} from '@/server/interaction-packages';
import {publicError,requireCondition} from '@/server/errors';
import {digestSchema} from '@/shared/component';
export const dynamic='force-dynamic';
export async function GET(_:Request,context:{params:Promise<{versionId:string;digest:string}>}){
 try{
  const {versionId,digest}=await context.params;
  requireCondition(z.uuid().safeParse(versionId).success&&digestSchema.safeParse(digest).success,404,'NOT_FOUND','作品组件不存在。');
  return Response.json(await publicPackage(versionId,digest),{headers:{'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});
 }catch(error){return publicError(error)}
}
