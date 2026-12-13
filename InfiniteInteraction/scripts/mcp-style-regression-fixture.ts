import {randomUUID} from 'node:crypto';
import {database} from '../server/db';
import {createMcpToken,revokeMcpToken} from '../server/mcp/auth';
import {callMcpToolV2} from '../server/mcp/v2/service';
async function main(){
 const actor=(await database().query("SELECT id,username FROM users WHERE username='mcp19-demo-local'")).rows[0];
 const token=await createMcpToken(actor,{name:'Style regression fixture',expiresInDays:1}),mcp={...actor,tokenId:token.id};
 const call=async(name:any,input:any)=>(await callMcpToolV2(mcp,name,input)).data;
 const apply=async(p:any)=>call('mcp_apply_proposal',{proposalId:p.id,expectedPayloadHash:p.payloadHash});
 try{
 const projectId=(await apply(await call('mcp_create_project_proposal',{idempotencyKey:randomUUID(),title:'MCP 样式回归 · 独立夹具'}))).result.projectId;
 const explicit={fontSize:20,fontWeight:500,lineHeight:1.5,textAlign:'left',textWrap:'wrap',cueFontSize:13,counterFontSize:16,cueColor:'#abcdef',counterColor:'#fedcba'};
 const options=['默认文字','显式文字','字段重置','整组重置'].map((label,i)=>({optionId:`new:o${i}`,label,rect:{x:0.05+(i%2)*0.5,y:0.3+Math.floor(i/2)*0.3,width:0.4,height:0.2},targetSceneId:'new:q1',...(i?{style:explicit}:{})}));
 const interaction={type:'interaction.upsert',sceneId:'new:start',interactionId:'new:choice',template:'choice',startTime:0,duration:120,options};
 const ops:any[]=['start','q1','q2','end'].map((sceneId,i)=>({type:'scene.create',sceneId:`new:${sceneId}`,title:sceneId,kind:i===0?'start':i===3?'end':'scene',position:{x:i*300,y:0}}));
 for(const sceneId of ['start','q1','q2'])ops.push({type:'scene.set_duration',sceneId:`new:${sceneId}`,duration:120});
 ops.push(interaction,{...interaction,options:options.map((o,i)=>({...o,...(i===2?{style:{fontSize:null,fontWeight:null,lineHeight:null,textAlign:null,textWrap:null}}:i===3?{style:null}:{})}))});
 for(const [i,id] of ['q1','q2'].entries())ops.push({type:'interaction.upsert',sceneId:`new:${id}`,interactionId:`new:tap${i}`,template:'rapid_click',startTime:0,duration:120,label:i?'显式 QTE':'默认 QTE',rect:{x:0.2,y:0.4,width:0.6,height:0.4},clickCount:2,qte:{prompt:'点击两次'},successTargetSceneId:i?'new:end':'new:q2',timeoutTargetSceneId:'new:end',...(i?{style:explicit}:{})});
 for(const [source,target] of [['q1','q2'],['q2','end']])ops.push({type:'exit.set',sourceSceneId:`new:${source}`,exit:{kind:'default'},targetSceneId:`new:${target}`});
 const p=await call('mcp_create_edit_proposal',{idempotencyKey:randomUUID(),projectId,baseRevision:0,summary:'文字默认/显式/重置',operations:ops});await apply(p);
 for(const id of ['start','q1','q2'])console.log(JSON.stringify(await call('mcp_get_scene',{projectId,sceneId:p.idMap[`new:${id}`],view:'clips'})));
 console.log(JSON.stringify({projectId,idMap:p.idMap}));
 }finally{await revokeMcpToken(actor,token.id);}
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>database().end());
