import {WebStandardStreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import {authenticateMcp,checkMcpRequest} from '@/server/mcp/auth';
import {createMcpServer} from '@/server/mcp/server';
import {publicError} from '@/server/errors';
export const runtime='nodejs';export const dynamic='force-dynamic';
async function handle(request:Request){try{checkMcpRequest(request);const actor=await authenticateMcp(request);const transport=new WebStandardStreamableHTTPServerTransport({enableJsonResponse:true,maxRequestBodySize:262144});const server=createMcpServer(actor);await server.connect(transport);const response=await transport.handleRequest(request);response.headers.set('Cache-Control','no-store');return response;}catch(error){return publicError(error);}}
export const POST=handle;
export async function GET(){return Response.json({jsonrpc:'2.0',error:{code:-32000,message:'Method not allowed.'},id:null},{status:405,headers:{Allow:'POST','Cache-Control':'no-store'}});}
export const DELETE=GET;
