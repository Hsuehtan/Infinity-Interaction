import {z} from 'zod';
import {authenticate} from '@/server/auth';
import {publicError} from '@/server/errors';
import {listPendingGenerationProposals} from '@/server/mcp/proposals';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){
  try{const actor=await authenticate(request);const projectId=z.uuid().parse(new URL(request.url).searchParams.get('projectId'));return Response.json(await listPendingGenerationProposals(actor,projectId),{headers:{'Cache-Control':'no-store'}});}
  catch(error){return publicError(error);}
}
