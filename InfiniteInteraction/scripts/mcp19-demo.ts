import {randomUUID} from 'node:crypto';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {database} from '../server/db';
import {provisionUser} from '../server/auth';
import {createMcpToken,revokeMcpToken} from '../server/mcp/auth';
import {createMcpV2Server} from '../server/mcp/v2/server';
import {createUpload,receiveUpload} from '../server/assets';
import {processNextMedia} from '../server/media-worker';

async function main(){
  process.env.MCP_ENABLED='true';process.env.MCP_V2_ENABLED='true';process.env.MCP_READ_RATE_LIMIT='300';process.env.MCP_WRITE_RATE_LIMIT='100';
  const username='mcp19-demo-local';
  const actor=(await database().query('SELECT id,username FROM users WHERE username=$1',[username])).rows[0]??await provisionUser(username,'Mcp19-local-demo!');
  const token=await createMcpToken(actor,{name:'Spec 19 local fixture',expiresInDays:1});
  const server=createMcpV2Server({...actor,tokenId:token.id}),client=new Client({name:'spec19-fixture',version:'1'});
  const [ct,st]=InMemoryTransport.createLinkedPair();await server.connect(st);await client.connect(ct);
  const directory=await mkdtemp(join(tmpdir(),'mcp19-'));
  const call=async(name:string,args:Record<string,unknown>)=>{const response=await client.callTool({name,arguments:args});if(response.isError)throw new Error(JSON.stringify(response.structuredContent));return(response.structuredContent as any).data;};
  const apply=async(p:any)=>call('mcp_apply_proposal',{proposalId:p.id,expectedPayloadHash:p.payloadHash});
  try{
    const resume=process.argv[2];
    let projectId:string,proposal:any,assetId:string;
    if(resume){projectId=resume;const rows=(await database().query("SELECT id_map FROM mcp_proposals WHERE project_id=$1 AND user_id=$2 AND kind='edit_project' AND status='applied' ORDER BY created_at",[projectId,actor.id])).rows;proposal={idMap:Object.assign({},...rows.map(row=>row.id_map))};assetId=(await database().query('SELECT id FROM assets WHERE project_id=$1',[projectId])).rows[0].id;}else{
    const created=await call('mcp_create_project_proposal',{idempotencyKey:randomUUID(),title:'Spec 19 · 雾港信标',ratio:'16:9',language:'zh-CN'});
    projectId=(await apply(created)).result.projectId;
    const video=join(directory,'beacon.mp4');
    const ffmpeg=(await import('ffmpeg-static')).default as unknown as string;
    execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=0x101d29:s=1280x720:r=24:d=12','-vf','drawbox=x=850:y=130:w=70:h=480:color=0x294858:t=fill,drawbox=x=830:y=120:w=110:h=45:color=0x77bdb4:t=fill,drawbox=x=0:y=610:w=1280:h=110:color=0x08121c:t=fill','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',video]);
    const bytes=await readFile(video);assetId=randomUUID();
    await createUpload(actor,projectId,{id:assetId,name:'本地暗色信标.mp4',mime:'video/mp4',size:bytes.length});
    await receiveUpload(actor,projectId,assetId,new Request('http://localhost/upload',{method:'PUT',body:bytes}));
    for(let i=0;i<30;i++){const row=(await database().query('SELECT status FROM assets WHERE id=$1',[assetId])).rows[0];if(row.status==='ready')break;if(row.status==='failed')throw new Error('Local video processing failed');await processNextMedia();}
    const operations=JSON.parse(await readFile('examples/mcp19-beacon.operations.json','utf8'));
    for(const id of ['start','qte','win','lose'])operations.push({type:'media.insert',sceneId:`new:${id}`,clipId:`new:video-${id}`,assetId,startTime:0,duration:12,role:'main'});
    proposal=await call('mcp_create_edit_proposal',{idempotencyKey:randomUUID(),projectId,baseRevision:0,summary:'完整信标示例',operations});await apply(proposal);
    }
    const ids=proposal.idMap;
    if(resume&&process.argv.includes('--refresh-layout')){
      const operations=JSON.parse(await readFile('examples/mcp19-beacon.operations.json','utf8'));
      const interaction=operations.find((op:any)=>op.interactionId==='new:click');
      const resolved=JSON.parse(JSON.stringify(interaction),(_key,value)=>typeof value==='string'&&ids[value]?ids[value]:value);
      const current=await call('mcp_get_project',{projectId});
      const edit=await call('mcp_create_edit_proposal',{idempotencyKey:randomUUID(),projectId,baseRevision:current.project.revision,summary:'窄屏 QTE 布局验收修正',operations:[resolved]});await apply(edit);
    }
    const revision=(await call('mcp_get_project',{projectId})).project.revision;
    const simulate=async(outcome:'success'|'timeout')=>call('mcp_simulate_playthrough',{projectId,expectedRevision:revision,steps:[
      {type:'activity',sceneId:ids['new:start'],interactionId:ids['new:choice'],action:'set',targetId:'choice',value:'charge'},
      ...(outcome==='success'?Array.from({length:3},(_,i)=>({type:'temporal',sceneId:ids['new:qte'],interactionId:ids['new:click'],action:'tap',targetId:'tap',time:1.8+i*.1,x:.5,y:.7})):[{type:'advance',sceneId:ids['new:qte'],toTime:10}]),
    ],expectedEndSceneId:ids[outcome==='success'?'new:win':'new:lose'],expectedAchievements:[{achievementId:ids['new:signal'],value:outcome==='success'?5:1,achieved:outcome==='success'}]});
    const success=await simulate('success'),timeout=await simulate('timeout');if(!success.passed||!timeout.passed)throw new Error(JSON.stringify({success,timeout}));
    const check=await call('mcp_validate_project',{projectId,expectedRevision:revision,level:'publish'});if(!check.canPublish)throw new Error(JSON.stringify(check));
    console.log(JSON.stringify({projectId,revision,account:username,preview:`http://127.0.0.1:3100/?project=${projectId}#preview`,idMap:ids,success:success.passed,timeout:timeout.passed,assetId}));
  }finally{await client.close();await server.close();await revokeMcpToken(actor,token.id);await rm(directory,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>database().end());
