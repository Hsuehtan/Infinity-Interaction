import {authenticate,checkOrigin} from '@/server/auth';
import {publicError,requireCondition} from '@/server/errors';
import {createMcpToken,listMcpTokens} from '@/server/mcp/auth';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function GET(request:Request){try{return Response.json({items:await listMcpTokens(await authenticate(request))},{headers:{'Cache-Control':'no-store'}});}catch(error){return publicError(error);}}
export async function POST(request:Request){try{checkOrigin(request);const actor=await authenticate(request);requireCondition(Number(request.headers.get('content-length')||0)<=4096,413,'BODY_TOO_LARGE','请求过大。');return Response.json(await createMcpToken(actor,await request.json()),{status:201,headers:{'Cache-Control':'no-store'}});}catch(error){return publicError(error);}}
