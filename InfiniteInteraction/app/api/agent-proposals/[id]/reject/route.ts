import {authenticate,checkOrigin} from '@/server/auth';import {publicError,requireCondition} from '@/server/errors';import {rejectProposal} from '@/server/mcp/proposals';import {z} from 'zod';
export const runtime='nodejs';export const dynamic='force-dynamic';
const schema=z.object({expectedPayloadHash:z.string().length(64)}).strict();
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){try{checkOrigin(request);const actor=await authenticate(request),{id}=await params;const body=schema.parse(await request.json());requireCondition(z.uuid().safeParse(id).success,404,'NOT_FOUND','提案不存在。');return Response.json(await rejectProposal(actor,id,body.expectedPayloadHash),{headers:{'Cache-Control':'no-store'}});}catch(error){return publicError(error);}}
