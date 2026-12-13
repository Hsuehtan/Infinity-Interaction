import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {provisionUser} from '../server/auth';
import {createMcpToken} from '../server/mcp/auth';
import {database} from '../server/db';

const port=3111,base=`http://127.0.0.1:${port}`;
async function main(){
 const actor=await provisionUser(`mcp-http-${randomUUID()}`,`Test-only-${randomUUID()}`);
 const token=await createMcpToken(actor,{name:'HTTP acceptance',expiresInDays:1});
 const child=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{cwd:process.cwd(),env:{...process.env,APP_ORIGIN:base,MCP_ENABLED:'true',MCP_V2_ENABLED:'true',MCP_PREFLIGHT_SIGNING_KEY:'http-acceptance-preflight-key-at-least-32-bytes'},stdio:['ignore','pipe','pipe']});
 let logs='';child.stdout.on('data',chunk=>logs+=String(chunk));child.stderr.on('data',chunk=>logs+=String(chunk));
 try{
  let ready=false;for(let attempt=0;attempt<60;attempt++){await new Promise(resolve=>setTimeout(resolve,250));try{const response=await fetch(`${base}/api/health`);if(response.ok){ready=true;break;}}catch{/* booting */}}
  if(!ready)throw new Error(`Next server did not become ready: ${logs.slice(-2000)}`);
  const client=new Client({name:'http-acceptance',version:'1.0.0'});
  const transport=new StreamableHTTPClientTransport(new URL(`${base}/api/mcp`),{requestInit:{headers:{Authorization:`Bearer ${token.token}`}}});
  await client.connect(transport);
  const tools=await client.listTools();if(tools.tools.length!==33)throw new Error(`Expected 33 tools, received ${tools.tools.length}`);
  const account=await client.callTool({name:'mcp_get_account',arguments:{}});if(account.isError||(account.structuredContent as any)?.data?.user?.id!==actor.id)throw new Error('Authenticated MCP account call failed');
  await client.close();
  const v2Client=new Client({name:'http-v2-acceptance',version:'2.0.0'});
  const v2Transport=new StreamableHTTPClientTransport(new URL(`${base}/api/mcp/v2`),{requestInit:{headers:{Authorization:`Bearer ${token.token}`}}});
  await v2Client.connect(v2Transport);
  const v2Tools=await v2Client.listTools();if(v2Tools.tools.length!==43)throw new Error(`Expected 43 V2 tools, received ${v2Tools.tools.length}`);
  const v2Account=await v2Client.callTool({name:'mcp_get_account',arguments:{}});if(v2Account.isError||(v2Account.structuredContent as any)?.data?.capabilities?.activeApiVersion!=='2')throw new Error(`Authenticated MCP V2 account call failed: ${JSON.stringify(v2Account).slice(0,2000)}`);
  await v2Client.close();
  console.log('MCP HTTP acceptance passed: V1 tools/list (33), V2 tools/list (43), authenticated calls.');
 }finally{
  child.kill('SIGTERM');
  await new Promise(resolve=>child.once('exit',resolve));
  await database().query('DELETE FROM users WHERE id=$1',[actor.id]);
  await database().end();
 }
}
main().catch(error=>{console.error(error instanceof Error?error.message:error);process.exitCode=1;});
