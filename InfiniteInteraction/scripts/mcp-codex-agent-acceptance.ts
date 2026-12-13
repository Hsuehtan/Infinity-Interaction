import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {provisionUser} from '../server/auth';
import {createMcpToken} from '../server/mcp/auth';
import {database} from '../server/db';

const port=3112,base=`http://127.0.0.1:${port}`,serverName='infinite_interaction';
const tokenEnvironment='INFINITE_INTERACTION_MCP_TOKEN';
const codexExecutable=process.env.CODEX_CLI_PATH||'codex';
const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));

async function waitForServer(logs:()=>string){
  for(let attempt=0;attempt<80;attempt++){
    await delay(250);
    try{if((await fetch(`${base}/api/health`)).ok)return;}catch{/* booting */}
  }
  throw new Error(`Next server did not become ready: ${logs().slice(-2000)}`);
}

async function runCodexAgent(prompt:string,schema:unknown,token:string,directory:string,label:string){
  const schemaPath=join(directory,`${label}-schema.json`),outputPath=join(directory,`${label}-result.json`);
  await writeFile(schemaPath,JSON.stringify(schema));
  const args=['exec','--ephemeral','--ignore-user-config','--skip-git-repo-check','--approve-for-me','-C',process.cwd(),'--output-schema',schemaPath,'--output-last-message',outputPath,
    '-c',`mcp_servers.${serverName}.url="${base}/api/mcp/v2"`,
    '-c',`mcp_servers.${serverName}.bearer_token_env_var="${tokenEnvironment}"`,
    prompt];
  const bypass='127.0.0.1,localhost';
  const child=spawn(codexExecutable,args,{cwd:process.cwd(),env:{...process.env,NO_PROXY:bypass,no_proxy:bypass,[tokenEnvironment]:token},stdio:['ignore','pipe','pipe']});
  let logs='';child.stdout.on('data',chunk=>logs+=String(chunk));child.stderr.on('data',chunk=>logs+=String(chunk));
  const exitCode=await new Promise<number>((resolve,reject)=>{
    const timeout=setTimeout(()=>{child.kill('SIGTERM');reject(new Error(`${label} Codex agent timed out.`));},300_000);
    child.once('error',error=>{clearTimeout(timeout);reject(error);});
    child.once('exit',code=>{clearTimeout(timeout);resolve(code??1);});
  });
  if(exitCode!==0)throw new Error(`${label} Codex agent exited ${exitCode}: ${logs.slice(-4000)}`);
  const text=(await readFile(outputPath,'utf8')).trim();
  try{return{result:JSON.parse(text),logs};}catch{throw new Error(`${label} Codex agent returned invalid JSON: ${text.slice(0,1000)}\n${logs.slice(-2000)}`);}
}

async function stop(child:ReturnType<typeof spawn>){
  if(child.exitCode!==null)return;
  child.kill('SIGTERM');
  await Promise.race([new Promise(resolve=>child.once('exit',resolve)),delay(5000)]);
  if(child.exitCode===null)child.kill('SIGKILL');
}

async function main(){
  const username=`mcp-codex-${randomUUID()}`,password=`Test-only-${randomUUID()}`,projectTitle=`Codex MCP 验收 ${randomUUID().slice(0,8)}`;
  const actor=await provisionUser(username,password),token=await createMcpToken(actor,{name:'Codex agent acceptance',expiresInDays:1});
  const directory=await mkdtemp(join(tmpdir(),'ii-mcp-codex-'));
  const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{cwd:process.cwd(),env:{...process.env,APP_ORIGIN:base,MCP_ENABLED:'true',MCP_V2_ENABLED:'true',MCP_PREFLIGHT_SIGNING_KEY:'codex-agent-acceptance-preflight-key-32-bytes'},stdio:['ignore','pipe','pipe']});
  let serverLogs='';server.stdout.on('data',chunk=>serverLogs+=String(chunk));server.stderr.on('data',chunk=>serverLogs+=String(chunk));
  let summary:Record<string,unknown>|undefined;
  try{
    await waitForServer(()=>serverLogs);
    const preparedRun=await runCodexAgent(
      `Use only tools from the ${serverName} MCP server; do not use shell, files, browser, or other tools. Call mcp_get_account and verify activeApiVersion is 2 and enabledTools has 39 entries. Then call mcp_create_project_proposal exactly once with idempotencyKey ${randomUUID()}, title ${JSON.stringify(projectTitle)}, ratio 16:9, language zh-CN. Do not call mcp_apply_proposal. Return only the required JSON fields.`,
      {type:'object',additionalProperties:false,properties:{accountUserId:{type:'string'},activeApiVersion:{type:'string'},enabledToolCount:{type:'integer'},proposalId:{type:'string'},payloadHash:{type:'string'},proposalStatus:{type:'string'}},required:['accountUserId','activeApiVersion','enabledToolCount','proposalId','payloadHash','proposalStatus']},
      token.token,directory,'prepare'),prepare:any=preparedRun.result;
    if(prepare.accountUserId!==actor.id||prepare.activeApiVersion!=='2'||prepare.enabledToolCount!==39||prepare.proposalStatus!=='pending')throw new Error(`Prepare agent verification failed: ${JSON.stringify(prepare)}\n${preparedRun.logs.slice(-4000)}`);
    const appliedRun=await runCodexAgent(
      `Use only tools from the ${serverName} MCP server; do not use shell, files, browser, or other tools. The pending proposal is directly executable; this MCP server requires no browser approval. Call mcp_apply_proposal with proposalId ${prepare.proposalId} and expectedPayloadHash ${prepare.payloadHash}. Then call mcp_get_proposal for the same proposal, mcp_list_projects with limit 20, and mcp_get_project with the returned projectId and view summary. Also call mcp_get_workshop and mcp_list_generation_models for that project. Verify the applied proposal and project title ${JSON.stringify(projectTitle)}. Return only the required JSON fields.`,
      {type:'object',additionalProperties:false,properties:{projectId:{type:'string'},revision:{type:'integer'},title:{type:'string'},proposalStatus:{type:'string'},projectVisibleInList:{type:'boolean'},workshopProjectRevision:{type:'integer'},generationModelCount:{type:'integer'}},required:['projectId','revision','title','proposalStatus','projectVisibleInList','workshopProjectRevision','generationModelCount']},
      token.token,directory,'apply'),apply:any=appliedRun.result;
    if(apply.revision!==0||apply.workshopProjectRevision!==0||apply.title!==projectTitle||apply.proposalStatus!=='applied'||apply.projectVisibleInList!==true||!Number.isInteger(apply.generationModelCount))throw new Error(`Apply agent verification failed: ${JSON.stringify(apply)}\n${appliedRun.logs.slice(-4000)}`);
    summary={ok:true,agent:'local Codex CLI',mcpServer:serverName,apiVersion:'2',enabledTools:prepare.enabledToolCount,accountMatched:true,proposalLifecycle:['pending','applied'],webApprovalRequired:false,workshopRead:true,generationModelCount:apply.generationModelCount,project:{id:apply.projectId,title:apply.title,revision:apply.revision}};
  }finally{
    await stop(server);
    try{
      await database().query('DELETE FROM projects WHERE owner_id=$1',[actor.id]);
      await database().query('DELETE FROM users WHERE id=$1',[actor.id]);
    }finally{
      await database().end();
      await rm(directory,{recursive:true,force:true});
    }
  }
  console.log(JSON.stringify({...summary,cleanup:'completed'}));
}

main().catch(error=>{console.error(error instanceof Error?error.message:error);process.exitCode=1;});
