import {normalizeDocument} from '../../shared/normalize-interactions';
import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {database} from '../../server/db';
import {provisionUser,type Actor} from '../../server/auth';
import {createProject} from '../../server/projects';
import {createMcpToken} from '../../server/mcp/auth';
import {createMcpV2Server} from '../../server/mcp/v2/server';
let actor:Actor,projectId:string,client:Client,server:ReturnType<typeof createMcpV2Server>;
const rect={x:0,y:0,width:0.4,height:0.2};
const clip=(id:string,other:object)=>({id,type:'button',enabled:true,startTime:0,duration:5,label:id,rect,...other});
const node=(id:string,type:string,clips:object[])=>({id,type,position:{x:0,y:0},data:{title:id,timeline:{version:2,duration:10,bookmarks:[],tracks:[{id:`track-${id}`,type:'interaction',name:'Interaction',clips}]}}});
const edge=(source:string,output:string,target:string)=>({id:randomUUID(),source,sourceHandle:output,target});
const key=(source:string,output:string)=>JSON.stringify([source,output]);
beforeAll(async()=>{
  vi.stubEnv('MCP_READ_RATE_LIMIT','1000');vi.stubEnv('MCP_WRITE_RATE_LIMIT','1000');
  actor=await provisionUser(`simulation-${randomUUID()}`,`Fixture-${randomUUID()}`);
  const p=await createProject(actor,'Simulation regressions');projectId=p.id;
  const document={title:p.title,settings:p.settings,references:[],achievements:{version:1,definitions:['score','idle'].map(id=>({id,name:id,description:'',min:0,max:10,initial:0,target:1})),components:[]},graph:{nodes:[
    node('start','start',['a','b'].map(id=>clip(id,{template:'choice',choiceGroupId:'choice',pauseOnShow:true,achievementActions:{success:[{achievementId:'score',formula:'X+1'}],timeout:[]}}))),
    node('qte','scene',[clip('tap',{template:'timed_click',mode:'qte',pauseOnShow:true,qte:{input:'click',clickCount:1},achievementActions:{success:[{achievementId:'score',formula:'X-1'}],timeout:[]}})]),node('end','end',[])],edges:[edge('start','button:a:click','qte'),edge('start','button:b:click','qte'),edge('qte','button:tap:click','end'),edge('qte','button:tap:timeout','end'),edge('qte','node:default','end')]}};
  await database().query('UPDATE projects SET document=$2 WHERE id=$1',[projectId,normalizeDocument(document as any)]);
  const token=await createMcpToken(actor,{name:'Regression',expiresInDays:1});server=createMcpV2Server({...actor,tokenId:token.id});client=new Client({name:'simulation-regression',version:'1'});const [ct,st]=InMemoryTransport.createLinkedPair();await server.connect(st);await client.connect(ct);
});
afterAll(async()=>{await client?.close();await server?.close();if(actor){await database().query('DELETE FROM projects WHERE owner_id=$1',[actor.id]);await database().query('DELETE FROM users WHERE id=$1',[actor.id]);}vi.unstubAllEnvs();await database().end();});
async function simulate(steps:object[]){const result=await client.callTool({name:'mcp_simulate_playthrough',arguments:{projectId,expectedRevision:0,steps,expectedEndSceneId:'end'}});expect(result.isError,JSON.stringify(result.structuredContent)).not.toBe(true);return(result.structuredContent as any).data;}
const choose=(optionId='a')=>({type:'activity',sceneId:'start',interactionId:'choice',targetId:'choice',action:'set',value:optionId});
const resolve=(outcome='success')=>({type:'temporal',sceneId:'qte',interactionId:'tap',action:outcome==='success'?'tap':'tick',time:outcome==='success'?1:5,targetId:'click',x:.1,y:.1});
const ending={type:'advance',sceneId:'end',toTime:10};
describe('MCP simulation output identity and achievement deltas',()=>{
  it('separates same-target choices, success, timeout and default; never covers an end self-edge',async()=>{
    const success=await simulate([choose(),resolve(),ending]);
    expect(success.coverage.testedOutputs).toEqual([key('start','activity:choice:a'),key('qte','activity:tap:click')]);
    expect(success.coverage.untestedOutputs).toEqual([key('start','activity:choice:b'),key('qte','activity:tap:timeout'),key('qte','node:default')]);
    expect(success.trace[0].achievements.changes).toEqual([{achievementId:'score',before:0,after:1,achieved:true}]);
    expect(success.trace[1].achievements.changes).toEqual([{achievementId:'score',before:1,after:0,achieved:true}]);
    expect(success.trace[2].achievements.changes).toEqual([]);
    const timeout=await simulate([choose('b'),resolve('timeout'),ending]);
    expect(timeout.trace[0].achievements.changes).toEqual([{achievementId:'score',before:0,after:1,achieved:true}]);
    expect(timeout.trace[1].achievements.changes).toEqual([]);expect(timeout.trace[2].achievements.changes).toEqual([]);
    // The scene default can only fire after the timed target releases playback.
    const {rows:[{document}]}=await database().query('SELECT document FROM projects WHERE id=$1',[projectId]);
    const fallback=structuredClone(document);
    fallback.graph.nodes[1].data.timeline.tracks[0].clips[0].activity.timeout.resume=true;
    fallback.graph.edges=fallback.graph.edges.filter((e:any)=>e.sourceHandle!=='activity:tap:timeout');
    const setDoc=(doc:unknown)=>database().query('UPDATE projects SET document=$2 WHERE id=$1',[projectId,doc]);
    await setDoc(fallback);
    const defaultRoute=await simulate([choose(),resolve('timeout'),{type:'advance',sceneId:'qte',toTime:10},{type:'finish_scene',sceneId:'qte'},ending]).finally(()=>setDoc(document));
    expect(defaultRoute.coverage.testedOutputs).toEqual([key('start','activity:choice:a'),key('qte','node:default')]);
    expect(defaultRoute.trace[1].achievements.changes).toEqual([]);
    const union=new Set([success,timeout,defaultRoute].flatMap(result=>result.coverage.testedOutputs));expect(union.size).toBe(5);
    expect(success.coverage.untestedOutputs.filter((id:string)=>!union.has(id))).toEqual([]);
  });
  it('does not count time advancement without a transition',async()=>{
    const result=await simulate([{type:'advance',sceneId:'start',toTime:1}]);
    expect(result.coverage.testedOutputs).toEqual([]);expect(result.coverage.untestedOutputs).toHaveLength(5);expect(result.trace[0].achievements.changes).toEqual([]);
  });
});
