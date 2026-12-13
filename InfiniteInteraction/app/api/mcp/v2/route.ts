import {WebStandardStreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import {authenticateMcp,checkMcpRequest} from '@/server/mcp/auth';
import {createMcpV2Server} from '@/server/mcp/v2/server';
import {assertMcpV2PreflightReady} from '@/server/mcp/v2/preflight';
import {publicError,requireCondition} from '@/server/errors';

export const runtime='nodejs';
export const dynamic='force-dynamic';

async function handle(request:Request){
  try{
    requireCondition(process.env.MCP_V2_ENABLED==='true',503,'MCP_V2_DISABLED','MCP V2 尚未启用。');
    assertMcpV2PreflightReady();
    checkMcpRequest(request);
    const actor=await authenticateMcp(request);
    const transport=new WebStandardStreamableHTTPServerTransport({enableJsonResponse:true,maxRequestBodySize:262144});
    const server=createMcpV2Server(actor);
    await server.connect(transport);
    const response=await transport.handleRequest(request);
    response.headers.set('Cache-Control','no-store');
    return response;
  }catch(error){return publicError(error);}
}

export const POST=handle;
export async function GET(){return Response.json({jsonrpc:'2.0',error:{code:-32000,message:'Method not allowed.'},id:null},{status:405,headers:{Allow:'POST','Cache-Control':'no-store'}});}
export const DELETE=GET;
