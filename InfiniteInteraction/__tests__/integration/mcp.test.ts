import {createMcpV2Server} from '../../server/mcp/v2/server';
import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import {provisionUser,type Actor} from '../../server/auth';
import {database} from '../../server/db';
import {authenticateMcp,createMcpToken,revokeMcpToken,type McpActor} from '../../server/mcp/auth';
import {callMcpTool} from '../../server/mcp/service';
import {approveProposal,rejectProposal} from '../../server/mcp/proposals';
import {callMcpToolV2} from '../../server/mcp/v2/service';
import {mcpOutputSchemasV2} from '../../shared/mcp-contracts-v2';
import {createMcpServer} from '../../server/mcp/server';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';

let actor:Actor,mcp:McpActor,raw:string;
beforeAll(async()=>{vi.stubEnv('MCP_READ_RATE_LIMIT','1000');vi.stubEnv('MCP_WRITE_RATE_LIMIT','1000');process.env.MCP_ENABLED='true';actor=await provisionUser(`mcp-${randomUUID()}`,`Test-only-${randomUUID()}`);const token=await createMcpToken(actor,{name:'Integration',expiresInDays:1});raw=token.token;mcp=await authenticateMcp(new Request('http://127.0.0.1:3100/api/mcp',{headers:{authorization:`Bearer ${raw}`}}));});
afterAll(async()=>{vi.unstubAllEnvs();if(actor){await database().query('DELETE FROM projects WHERE owner_id=$1',[actor.id]);await database().query('DELETE FROM users WHERE id=$1',[actor.id]);}await database().end();});

describe('真实 PostgreSQL · MCP 提案闭环',()=>{
  it('round-trips all four reference categories through V2 with typed ready assets',async()=>{
    const [ct,st]=InMemoryTransport.createLinkedPair(),server=createMcpV2Server(mcp),client=new Client({name:'reference-author',version:'1'});
    await server.connect(st);await client.connect(ct);
    const call=async(name:string,args:any)=>{const result=await client.callTool({name,arguments:args});expect(result.isError,JSON.stringify(result.structuredContent)).not.toBe(true);return(result.structuredContent as any).data;};
    const apply=async(p:any)=>call('mcp_apply_proposal',{proposalId:p.id,expectedPayloadHash:p.payloadHash});
    const assetIds=[randomUUID(),randomUUID()];
    try{
      const projectId=(await apply(await call('mcp_create_project_proposal',{idempotencyKey:randomUUID(),title:'Four reference categories'}))).result.projectId;
      for(const [index,type]of ['image','audio'].entries())await database().query("INSERT INTO assets(id,project_id,name,type,status,storage_key,metadata) VALUES($1,$2,$3,$4,'ready',$5,$6)",[assetIds[index],projectId,`Fixture ${type}`,type,`reference-fixture/${assetIds[index]}`,JSON.stringify({mime:type==='image'?'image/png':'audio/mpeg'})]);
      const operations=['person','scene','prop','voice'].map(category=>({type:'reference.upsert',referenceId:`new:${category}`,category,name:`${category} fixture`,description:`Complete ${category} description`,assetIds:[assetIds[category==='voice'?1:0]]}));
      const p=await call('mcp_create_edit_proposal',{idempotencyKey:randomUUID(),projectId,baseRevision:0,summary:'Four typed references',operations});await apply(p);
      for(const op of operations){
        const result=await call('mcp_list_references',{projectId,expectedRevision:1,category:op.category,query:op.name});
        expect(result.items).toEqual([expect.objectContaining({id:p.idMap[op.referenceId],name:op.name,description:op.description,assetIds:op.assetIds,editable:true,legacy:false})]);
      }
    }finally{await database().query('DELETE FROM assets WHERE id=ANY($1::uuid[])',[assetIds]);await client.close();await server.close();}
  });
  it('pages achievement snapshots and restores component edits through MCP undo and redo',async()=>{
    const [ct,st]=InMemoryTransport.createLinkedPair(),server=createMcpV2Server(mcp),client=new Client({name:'achievement-lifecycle',version:'1'});
    await server.connect(st);await client.connect(ct);
    const call=async(name:string,args:any)=>{const result=await client.callTool({name,arguments:args});expect(result.isError,JSON.stringify(result.structuredContent)).not.toBe(true);return(result.structuredContent as any).data;};
    const apply=async(p:any)=>call('mcp_apply_proposal',{proposalId:p.id,expectedPayloadHash:p.payloadHash});
    try{
      const projectId=(await apply(await call('mcp_create_project_proposal',{idempotencyKey:randomUUID(),title:'Achievement lifecycle'}))).result.projectId;
      const edit=async(baseRevision:number,operations:any[])=>call('mcp_create_edit_proposal',{idempotencyKey:randomUUID(),projectId,baseRevision,summary:'Lifecycle',operations});
      const definitions=['a','b'].map(id=>({id:`new:${id}`,name:id,description:'',min:0,max:10,initial:0,target:5}));
      const p=await edit(0,[...definitions.map(definition=>({type:'achievement.upsert',definition})),{type:'achievement-component.upsert',component:{id:'new:component',name:'Empty HUD',width:100,height:50,layers:[]}},{type:'scene.create',sceneId:'new:start',kind:'start',title:'Start',position:{x:0,y:0}},{type:'achievement-clip.insert',sceneId:'new:start',clipId:'new:mount',componentId:'new:component',startTime:0,duration:3,rect:{x:0,y:0,width:0.5,height:0.2}}]);
      const first=await apply(p);expect(await apply(p)).toEqual(first);
      const page=await call('mcp_list_achievements',{projectId,limit:1});expect(page.items).toHaveLength(1);expect(page.nextCursor).toBeTruthy();
      const second=await call('mcp_list_achievements',{projectId,limit:1,cursor:page.nextCursor});expect(second.items[0].definition.id).not.toBe(page.items[0].definition.id);expect(second.nextCursor).toBeNull();
      const moved=await edit(1,[{type:'achievement-clip.update',sceneId:p.idMap['new:start'],clipId:p.idMap['new:mount'],patch:{startTime:0.5,duration:2,opacity:0.5,rotation:12,rect:{x:0.1,y:0.2,width:0.4,height:0.3}}}]);await apply(moved);
      const stale=await client.callTool({name:'mcp_list_achievements',arguments:{projectId,limit:1,cursor:page.nextCursor}});expect(stale.structuredContent).toMatchObject({ok:false,error:{code:'SNAPSHOT_CHANGED'}});
      const read=()=>call('mcp_get_achievement_component',{projectId,componentId:p.idMap['new:component']});expect((await read()).uses[0]).toMatchObject({startTime:0.5,duration:2,rect:{x:0.1,y:0.2,width:0.4,height:0.3}});
      for(const direction of ['undo','redo']){
        const summary=await call('mcp_get_project',{projectId});
        const h=await call('mcp_create_history_proposal',{idempotencyKey:randomUUID(),projectId,baseRevision:summary.project.revision,direction,expectedCommandId:summary.history[direction==='undo'?'undoCommandId':'redoCommandId']});await apply(h);
        expect((await read()).uses[0].startTime).toBe(direction==='undo'?0:0.5);
      }
      const summary=await call('mcp_get_project',{projectId});
      await apply(await edit(summary.project.revision,[{type:'achievement-clip.remove',sceneId:p.idMap['new:start'],clipId:p.idMap['new:mount']},{type:'achievement-component.remove',id:p.idMap['new:component']},...definitions.map(d=>({type:'achievement.remove',id:p.idMap[d.id]}))]));
      expect((await call('mcp_list_achievements',{projectId})).items).toEqual([]);expect((await call('mcp_list_achievement_components',{projectId})).items).toEqual([]);
    }finally{await client.close();await server.close();}
  });

  it('reads legacy empty achievements through the real V2 protocol',async()=>{
    const prepared=(await callMcpTool(mcp,'mcp_create_project_proposal',{idempotencyKey:randomUUID(),title:'Achievement reads'})).data;
    const projectId=(await callMcpTool(mcp,'mcp_apply_proposal',{proposalId:prepared.id,expectedPayloadHash:prepared.payloadHash})).data.result.projectId;
    const [ct,st]=InMemoryTransport.createLinkedPair(),server=createMcpV2Server(mcp),client=new Client({name:'achievement-reader',version:'1'});
    await server.connect(st);await client.connect(ct);
    try{
      for(const name of ['mcp_list_achievements','mcp_list_achievement_components']){
        const result=await client.callTool({name,arguments:{projectId,expectedRevision:0}});
        expect(result.isError).not.toBe(true);
        expect(result.structuredContent).toMatchObject({ok:true,data:{projectId,revision:0,items:[],nextCursor:null}});
      }
      const proposal=await client.callTool({name:'mcp_create_edit_proposal',arguments:{projectId,baseRevision:0,idempotencyKey:randomUUID(),summary:'Achievement assembly',operations:[
        {type:'achievement.upsert',definition:{id:'new:score',name:'Score',description:'Demo',min:0,max:10,initial:0,target:5}},
        {type:'achievement-component.upsert',component:{id:'new:hud',name:'HUD',width:200,height:50,layers:[{id:'new:bar',name:'Score',type:'progress',x:0,y:0,width:200,height:50,rotation:0,opacity:1,visible:true,achievementId:'new:score',style:'bar',color:'#ffffff',background:'#000000',borderColor:'#ffffff',borderWidth:0,showValue:true,segments:5}]}},
        {type:'scene.create',sceneId:'new:scene',kind:'start',title:'Start',position:{x:0,y:0}},
        {type:'scene.create',sceneId:'new:end',kind:'end',title:'End',position:{x:300,y:0}},
        {type:'achievement-clip.insert',sceneId:'new:scene',clipId:'new:clip',componentId:'new:hud',startTime:0,duration:5,rect:{x:0.1,y:0.1,width:0.5,height:0.1}},
        {type:'interaction.upsert',sceneId:'new:scene',interactionId:'new:qte',template:'timed_click',startTime:1,duration:2,label:'Act',rect:{x:0.2,y:0.5,width:0.4,height:0.2},successTargetSceneId:'new:end',timeoutTargetSceneId:'new:end',style:{fillColor:'#112233',fillOpacity:0.3},qte:{prompt:'Click now',showCountdown:false},achievementActions:{success:[{achievementId:'new:score',formula:'X+5'}],timeout:[]}}
      ]}});
      expect(proposal.isError).not.toBe(true);
      const prepared=(proposal.structuredContent as any).data;
      const applied=await client.callTool({name:'mcp_apply_proposal',arguments:{proposalId:prepared.id,expectedPayloadHash:prepared.payloadHash}});
      expect(applied.isError).not.toBe(true);
      const component=await client.callTool({name:'mcp_get_achievement_component',arguments:{projectId,componentId:prepared.idMap['new:hud'],expectedRevision:1}});
      expect(component.isError).not.toBe(true);
      expect(component.structuredContent).toMatchObject({data:{achievementIds:[prepared.idMap['new:score']],uses:[{nodeId:prepared.idMap['new:scene'],clipId:prepared.idMap['new:clip']}]}});
      const scene=await client.callTool({name:'mcp_get_scene',arguments:{projectId,sceneId:prepared.idMap['new:scene'],view:'clips'}});
      expect(scene.isError).not.toBe(true);
      expect((scene.structuredContent as any).data.items).toEqual(expect.arrayContaining([expect.objectContaining({type:'achievement',componentId:prepared.idMap['new:hud']}),expect.objectContaining({type:'interaction',style:expect.objectContaining({fillColor:'#112233'}),achievementActions:{success:[{achievementId:prepared.idMap['new:score'],formula:'X+5'}],timeout:[]}})]));
      const simulate=async(value:number)=>client.callTool({name:'mcp_simulate_playthrough',arguments:{projectId,expectedRevision:1,expectedEndSceneId:prepared.idMap['new:end'],steps:[{type:'resolve_interaction',sceneId:prepared.idMap['new:scene'],interactionId:prepared.idMap['new:qte'],atTime:1.5,outcome:'success'}],expectedAchievements:[{achievementId:prepared.idMap['new:score'],value,achieved:true}]}});
      const simulation=await simulate(5);
      expect(simulation.isError).not.toBe(true);
      expect(simulation.structuredContent).toMatchObject({data:{passed:true,initialAchievements:{values:{[prepared.idMap['new:score']]:0}},final:{achievements:{values:{[prepared.idMap['new:score']]:5},achieved:{[prepared.idMap['new:score']]:true}}}}});
      const timeout=await client.callTool({name:'mcp_simulate_playthrough',arguments:{projectId,expectedRevision:1,steps:[{type:'resolve_interaction',sceneId:prepared.idMap['new:scene'],interactionId:prepared.idMap['new:qte'],atTime:3,outcome:'timeout'}],expectedAchievements:[{achievementId:prepared.idMap['new:score'],value:0,achieved:false}]}});
      expect(timeout.structuredContent).toMatchObject({data:{passed:true,final:{achievements:{achieved:{[prepared.idMap['new:score']]:false}}}}});
      const mismatch=await simulate(6);
      expect(mismatch.structuredContent).toMatchObject({data:{passed:false,issues:[{code:'ACHIEVEMENT_ASSERTION_FAILED'}]}});
      const summary=await client.callTool({name:'mcp_get_project',arguments:{projectId,view:'summary'}});
      expect(summary.isError).not.toBe(true);
      const rejected=async(operations:any[],baseRevision=1)=>client.callTool({name:'mcp_create_edit_proposal',arguments:{projectId,baseRevision,idempotencyKey:randomUUID(),summary:'Negative protocol coverage',operations}});
      const inUse=await rejected([{type:'achievement-component.remove',id:prepared.idMap['new:hud']}]);
      expect(inUse.structuredContent).toMatchObject({ok:false,error:{code:'ACHIEVEMENT_IN_USE',details:{uses:[{nodeId:prepared.idMap['new:scene'],clipId:prepared.idMap['new:clip'],startTime:0,duration:5}]}}});
      const usedDefinition=await rejected([{type:'achievement.remove',id:prepared.idMap['new:score']}]);
      expect(usedDefinition.structuredContent).toMatchObject({ok:false,error:{code:'ACHIEVEMENT_IN_USE'}});
      const stale=await rejected([{type:'achievement.remove',id:prepared.idMap['new:score']}],0);
      expect(stale.structuredContent).toMatchObject({ok:false,error:{code:'REVISION_CONFLICT'}});
      const missingBinding=await rejected([{type:'achievement-clip.insert',sceneId:prepared.idMap['new:scene'],clipId:'new:bad',componentId:'missing',startTime:0,duration:1,rect:{x:0,y:0,width:0.2,height:0.1}}]);
      expect(missingBinding.structuredContent).toMatchObject({ok:false,error:{code:'COMPONENT_MISSING'}});
      const foreignProposal=(await callMcpTool(mcp,'mcp_create_project_proposal',{idempotencyKey:randomUUID(),title:'Foreign fixture'})).data;
      const foreignProjectId=(await callMcpTool(mcp,'mcp_apply_proposal',{proposalId:foreignProposal.id,expectedPayloadHash:foreignProposal.payloadHash})).data.result.projectId;
      const foreignAsset=randomUUID(),pendingAsset=randomUUID();
      try{
        await database().query("INSERT INTO assets(id,project_id,name,type,status,storage_key) VALUES ($1,$2,'Foreign','image','ready',$5),($3,$4,'Pending','image','pending',$6)",[foreignAsset,foreignProjectId,pendingAsset,projectId,foreignAsset,pendingAsset]);
        for(const assetId of [foreignAsset,pendingAsset]){
          const unavailable=await rejected([{type:'interaction.upsert',sceneId:prepared.idMap['new:scene'],interactionId:prepared.idMap['new:qte'],template:'timed_click',startTime:1,duration:2,label:'Act',rect:{x:0.2,y:0.5,width:0.4,height:0.2},successTargetSceneId:prepared.idMap['new:end'],timeoutTargetSceneId:prepared.idMap['new:end'],style:{backgroundImageAssetId:assetId}}]);
          expect(unavailable.structuredContent).toMatchObject({ok:false,error:{code:'ASSET_UNAVAILABLE'}});
        }
      }finally{await database().query('DELETE FROM assets WHERE id=ANY($1::uuid[])',[[foreignAsset,pendingAsset]]);}
      const readAgain=await client.callTool({name:'mcp_get_project',arguments:{projectId}});
      expect(readAgain.structuredContent).toMatchObject({data:{project:{revision:1}}});
      const missing=await client.callTool({name:'mcp_get_achievement_component',arguments:{projectId,componentId:'missing'}});
      expect(missing.structuredContent).toMatchObject({ok:false,error:{code:'NOT_FOUND'}});
      const badSettlement=await rejected([{type:'interaction.upsert',sceneId:prepared.idMap['new:scene'],interactionId:prepared.idMap['new:qte'],template:'timed_click',startTime:1,duration:2,label:'Act',rect:{x:0.2,y:0.5,width:0.4,height:0.2},successTargetSceneId:prepared.idMap['new:end'],timeoutTargetSceneId:prepared.idMap['new:end'],achievementActions:{success:[{achievementId:prepared.idMap['new:score'],formula:'1/X'}]}}]);
      expect(badSettlement.isError).not.toBe(true);
      const badProposal=(badSettlement.structuredContent as any).data;
      expect((await client.callTool({name:'mcp_apply_proposal',arguments:{proposalId:badProposal.id,expectedPayloadHash:badProposal.payloadHash}})).isError).not.toBe(true);
      const diagnosis=await client.callTool({name:'mcp_simulate_playthrough',arguments:{projectId,expectedRevision:2,expectedEndSceneId:prepared.idMap['new:end'],steps:[{type:'resolve_interaction',sceneId:prepared.idMap['new:scene'],interactionId:prepared.idMap['new:qte'],atTime:1.5,outcome:'success'}]}});
      expect(diagnosis.structuredContent).toMatchObject({data:{passed:false,issues:expect.arrayContaining([expect.objectContaining({code:'ACHIEVEMENT_SETTLEMENT_FAILED'})]),final:{achievements:{values:{[prepared.idMap['new:score']]:0}}}}});

    }finally{await client.close();await server.close();}
  });
  it('negotiates with the official MCP client and exposes all 33 tools',async()=>{
    const [clientTransport,serverTransport]=InMemoryTransport.createLinkedPair();
    const server=createMcpServer(mcp),client=new Client({name:'acceptance-client',version:'1.0.0'});
    await server.connect(serverTransport);await client.connect(clientTransport);
    const tools=await client.listTools();expect(tools.tools).toHaveLength(33);
    const account=await client.callTool({name:'mcp_get_account',arguments:{}});
    expect(account.isError).not.toBe(true);expect(account.structuredContent).toMatchObject({ok:true,data:{user:{id:actor.id}}});
    await client.close();await server.close();
  });
  it.each(['1','2'] as const)('V%s applies pending proposals without browser approval and keeps replay exact',async(apiVersion)=>{
    const call=apiVersion==='1'?callMcpTool:callMcpToolV2;
    const prepared=(await call(mcp,'mcp_create_project_proposal',{idempotencyKey:randomUUID(),title:'MCP 项目',ratio:'16:9',language:'zh-CN'})).data;
    expect(prepared.status).toBe('pending');
    expect(prepared.validation.canApply).toBe(true);
    expect(prepared.approval).toBeNull();
    const first=(await call(mcp,'mcp_apply_proposal',{proposalId:prepared.id,expectedPayloadHash:prepared.payloadHash})).data;
    const second=(await call(mcp,'mcp_apply_proposal',{proposalId:prepared.id,expectedPayloadHash:prepared.payloadHash})).data;
    expect(second).toEqual(first);expect(first.result.projectId).toMatch(/^[0-9a-f-]{36}$/);
    const listed=(await callMcpTool(mcp,'mcp_list_projects',{limit:20})).data;
    expect(listed.items).toContainEqual(expect.objectContaining({id:first.result.projectId,title:'MCP 项目'}));

    const edit=(await callMcpTool(mcp,'mcp_create_edit_proposal',{idempotencyKey:randomUUID(),projectId:first.result.projectId,baseRevision:0,summary:'创建入口与结局',operations:[
      {type:'scene.create',sceneId:'new:intro',kind:'start',title:'入口',position:{x:0,y:0},bodyText:'开始'},
      {type:'scene.create',sceneId:'new:end',kind:'end',title:'结局',position:{x:400,y:0}},
      {type:'exit.set',sourceSceneId:'new:intro',exit:{kind:'default'},targetSceneId:'new:end'},
    ]})).data;
    expect(edit.idMap).toMatchObject({'new:intro':expect.any(String),'new:end':expect.any(String)});
    const applied=(await call(mcp,'mcp_apply_proposal',{proposalId:edit.id,expectedPayloadHash:edit.payloadHash})).data;
    expect(applied.result.revision).toBe(1);
    expect((await call(mcp,'mcp_get_proposal',{proposalId:edit.id})).data).toMatchObject({status:'applied',approval:null});
    const scenes=(await callMcpTool(mcp,'mcp_get_project',{projectId:first.result.projectId,view:'scenes',expectedRevision:1})).data;
    expect(scenes.items.map((item:any)=>item.title)).toEqual(['入口','结局']);
  });

  it('reports Agent-managed policy in the strict V2 account response',async()=>{
    const data=(await callMcpToolV2(mcp,'mcp_get_account',{})).data;
    expect(data.confirmationPolicy).toMatchObject({projectCreation:'agent_managed',projectEdit:'agent_managed',assetEdit:'agent_managed',history:'agent_managed',generation:'agent_managed',publish:'agent_managed'});
    expect(mcpOutputSchemasV2.mcp_get_account.safeParse({ok:true,data,warnings:[],meta:{apiVersion:'2',traceId:randomUUID()}}).success).toBe(true);
  });

  it('preserves hash, connection, expiry and rejected/cancelled protections without approvals',async()=>{
    const prepare=async()=>(await callMcpTool(mcp,'mcp_create_project_proposal',{idempotencyKey:randomUUID(),title:'Guard fixture'})).data;
    const p=await prepare(),apply=(proposal:any,actor=mcp,hash=proposal.payloadHash)=>callMcpTool(actor,'mcp_apply_proposal',{proposalId:proposal.id,expectedPayloadHash:hash});
    await expect(apply(p,mcp,'0'.repeat(64))).rejects.toMatchObject({code:'PAYLOAD_MISMATCH'});
    const otherToken=await createMcpToken(actor,{name:'Other connection',expiresInDays:1});
    await expect(apply(p,{...mcp,tokenId:otherToken.id})).rejects.toMatchObject({code:'PROPOSAL_INVALIDATED'});
    await expect(apply(p,{...mcp,id:randomUUID()})).rejects.toMatchObject({code:'NOT_FOUND'});
    await rejectProposal(actor,p.id,p.payloadHash);
    await expect(apply(p)).rejects.toMatchObject({code:'PROPOSAL_STATE_CONFLICT'});
    const cancelled=await prepare();
    await callMcpTool(mcp,'mcp_cancel_proposal',{proposalId:cancelled.id,expectedPayloadHash:cancelled.payloadHash});
    await expect(apply(cancelled)).rejects.toMatchObject({code:'PROPOSAL_STATE_CONFLICT'});
    const expired=await prepare();
    await database().query("UPDATE mcp_proposals SET expires_at=now()-interval '1 second' WHERE id=$1",[expired.id]);
    expect((await callMcpTool(mcp,'mcp_get_proposal',{proposalId:expired.id})).data.validation.canApply).toBe(false);
    await expect(apply(expired)).rejects.toMatchObject({code:'PROPOSAL_EXPIRED'});
    const legacy=await prepare();
    await approveProposal(actor,legacy.id,legacy.payloadHash);
    expect((await apply(legacy)).data.status).toBe('applied');
  });

  it('keeps revision conflicts enforced when pending edits are executed',async()=>{
    const p=(await callMcpTool(mcp,'mcp_create_project_proposal',{idempotencyKey:randomUUID(),title:'Revision guard'})).data;
    const projectId=(await callMcpTool(mcp,'mcp_apply_proposal',{proposalId:p.id,expectedPayloadHash:p.payloadHash})).data.result.projectId;
    const prepare=async(title:string)=>(await callMcpTool(mcp,'mcp_create_edit_proposal',{idempotencyKey:randomUUID(),projectId,baseRevision:0,summary:title,operations:[{type:'project.update',title}]})).data;
    const a=await prepare('First'),b=await prepare('Second');
    await callMcpTool(mcp,'mcp_apply_proposal',{proposalId:a.id,expectedPayloadHash:a.payloadHash});
    await expect(callMcpTool(mcp,'mcp_apply_proposal',{proposalId:b.id,expectedPayloadHash:b.payloadHash})).rejects.toMatchObject({code:'REVISION_CONFLICT'});
  });

  it('executes interaction review, history and private-version publication without browser approval',async()=>{
    const call=async(name:Parameters<typeof callMcpToolV2>[1],input:any)=>(await callMcpToolV2(mcp,name,input)).data;
    const apply=async(p:any)=>{expect(p.validation.canApply).toBe(true);return call('mcp_apply_proposal',{proposalId:p.id,expectedPayloadHash:p.payloadHash});};
    const projectId=(await apply(await call('mcp_create_project_proposal',{idempotencyKey:randomUUID(),title:'Autonomous fixture'}))).result.projectId;
    const edit=await call('mcp_create_edit_proposal',{idempotencyKey:randomUUID(),projectId,baseRevision:0,summary:'可复核互动',operations:[
      {type:'scene.create',sceneId:'new:start',kind:'start',title:'Start',position:{x:0,y:0}},
      {type:'scene.create',sceneId:'new:end',kind:'end',title:'End',position:{x:300,y:0}},
      {type:'scene.set_duration',sceneId:'new:start',duration:2},
      {type:'interaction.upsert',sceneId:'new:start',interactionId:'new:qte',template:'timed_click',startTime:0,duration:1,label:'Continue',rect:{x:0.1,y:0.1,width:0.3,height:0.2},successTargetSceneId:'new:end',timeoutTargetSceneId:'new:end'},
      {type:'exit.set',sourceSceneId:'new:start',exit:{kind:'default'},targetSceneId:'new:end'},
    ]});
    await apply(edit);
    const sceneId=edit.idMap['new:start'],interactionId=edit.idMap['new:qte'];
    // Seed a pending visual review in this isolated fixture, as a media edit does.
    const fixture=(await database().query('SELECT document FROM projects WHERE id=$1',[projectId])).rows[0].document;
    const fixtureScene=fixture.graph.nodes.find((node:any)=>node.id===sceneId);
    fixtureScene.data.timeline.tracks.flatMap((track:any)=>track.clips).find((clip:any)=>clip.id===interactionId).reviewRequired='position';
    await database().query('UPDATE projects SET document=$2 WHERE id=$1',[projectId,fixture]);
    const clips=await call('mcp_get_scene',{projectId,sceneId,view:'clips'});
    expect(clips.items[0].reviewRequired).toBe(true);
    const review=await call('mcp_create_edit_proposal',{idempotencyKey:randomUUID(),projectId,baseRevision:1,summary:'Agent 复核',operations:[{type:'interaction.review',sceneId,interactionId,expectedReviewFingerprint:clips.items[0].reviewFingerprint,note:'Fixture window and rectangle checked'}]});
    await apply(review);
    expect((await call('mcp_get_proposal',{proposalId:review.id})).approval).toBeNull();
    const current=await call('mcp_get_project',{projectId,view:'summary'});
    const undo=await call('mcp_create_history_proposal',{idempotencyKey:randomUUID(),projectId,baseRevision:2,direction:'undo',expectedCommandId:current.history.undoCommandId});
    expect((await apply(undo)).result.revision).toBe(3);
    const afterUndo=await call('mcp_get_project',{projectId,view:'summary'});
    const redo=await call('mcp_create_history_proposal',{idempotencyKey:randomUUID(),projectId,baseRevision:3,direction:'redo',expectedCommandId:afterUndo.history.redoCommandId});
    expect((await apply(redo)).result.revision).toBe(4);
    expect((await call('mcp_validate_project',{projectId,level:'publish'})).canPublish).toBe(true);
    const frozen=await call('mcp_freeze_version',{idempotencyKey:randomUUID(),projectId,sourceRevision:4});
    const publication=await call('mcp_create_publication_proposal',{idempotencyKey:randomUUID(),projectId,versionId:frozen.version.id,expectedBuildGeneration:0,shareScope:'unlisted'});
    const built=await apply(publication);
    expect(built.result).toMatchObject({kind:'publish_version',buildGeneration:1});
    expect(await call('mcp_apply_proposal',{proposalId:publication.id,expectedPayloadHash:publication.payloadHash})).toEqual(built);
    expect((await call('mcp_get_proposal',{proposalId:publication.id})).approval).toBeNull();
  });

  it('keeps idempotency global and revocation invalidates pending work',async()=>{
    const key=randomUUID();await callMcpTool(mcp,'mcp_create_project_proposal',{idempotencyKey:key,title:'待撤销'});
    await expect(callMcpTool(mcp,'mcp_create_project_proposal',{idempotencyKey:key,title:'不同内容'})).rejects.toMatchObject({code:'IDEMPOTENCY_CONFLICT'});
    const pending=(await callMcpTool(mcp,'mcp_create_project_proposal',{idempotencyKey:randomUUID(),title:'撤销连接'})).data;
    await revokeMcpToken(actor,mcp.tokenId);
    await expect(authenticateMcp(new Request('http://127.0.0.1:3100/api/mcp',{headers:{authorization:`Bearer ${raw}`}}))).rejects.toMatchObject({code:'TOKEN_REVOKED'});
    const row=(await database().query('SELECT status FROM mcp_proposals WHERE id=$1',[pending.id])).rows[0];expect(row.status).toBe('invalidated');
  });
});
