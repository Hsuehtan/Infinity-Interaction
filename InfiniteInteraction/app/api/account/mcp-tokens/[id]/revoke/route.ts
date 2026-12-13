import {authenticate,checkOrigin} from '@/server/auth';
import {publicError,requireCondition} from '@/server/errors';
import {revokeMcpToken} from '@/server/mcp/auth';
import {z} from 'zod';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){try{checkOrigin(request);const {id}=await params;requireCondition(z.uuid().safeParse(id).success,404,'TOKEN_NOT_FOUND','连接不存在。');return Response.json(await revokeMcpToken(await authenticate(request),id),{headers:{'Cache-Control':'no-store'}});}catch(error){return publicError(error);}}
