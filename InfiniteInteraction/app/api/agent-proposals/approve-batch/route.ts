import {z} from 'zod';
import {authenticate,checkOrigin} from '@/server/auth';
import {publicError} from '@/server/errors';
import {approveGenerationBatch} from '@/server/mcp/proposals';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const schema=z.object({commandId:z.uuid(),projectId:z.uuid(),proposals:z.array(z.object({proposalId:z.uuid(),expectedPayloadHash:z.string().regex(/^[a-f0-9]{64}$/)}).strict()).min(1).max(20)}).strict();

export async function POST(request:Request){
  try{checkOrigin(request);const actor=await authenticate(request);return Response.json(await approveGenerationBatch(actor,schema.parse(await request.json())),{headers:{'Cache-Control':'no-store'}});}
  catch(error){return publicError(error);}
}
