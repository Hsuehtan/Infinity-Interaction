import {describe,expect,it} from 'vitest';
import {MCP_TOOL_NAMES,editOperationSchema,mcpInputSchemas} from '../../shared/mcp-contracts';
import {projectSimulationStatus} from '../../server/mcp/service';

describe('MCP v1 contracts',()=>{
  it('projects shared runtime states into the simulation response contract',()=>{
    expect(projectSimulationStatus('running','scene')).toBe('playing');
    expect(projectSimulationStatus('running','end')).toBe('ended');
    expect(projectSimulationStatus('ended',undefined)).toBe('ended');
  });
  it('publishes exactly the 33 required tools with strict schemas',()=>{
    expect(MCP_TOOL_NAMES).toHaveLength(33);
    expect(new Set(MCP_TOOL_NAMES).size).toBe(33);
    expect(Object.keys(mcpInputSchemas).sort()).toEqual([...MCP_TOOL_NAMES].sort());
    expect(mcpInputSchemas.mcp_get_account.safeParse({spoofedUserId:'x'}).success).toBe(false);
    expect(mcpInputSchemas.mcp_apply_proposal.safeParse({proposalId:crypto.randomUUID(),expectedPayloadHash:'a'.repeat(64),approvedBy:'agent'}).success).toBe(false);
  });
  it('accepts semantic edits and rejects whole-document or code escape hatches',()=>{
    expect(editOperationSchema.safeParse({type:'scene.create',sceneId:'new:intro',kind:'start',title:'入口',position:{x:0,y:0},bodyText:'故事'}).success).toBe(true);
    expect(editOperationSchema.safeParse({type:'project.replace',document:{graph:{nodes:[]}}}).success).toBe(false);
    expect(editOperationSchema.safeParse({type:'run_code',source:'process.exit()'}).success).toBe(false);
    expect(editOperationSchema.safeParse({type:'media.insert',sceneId:'scene-a',clipId:'new:clip',assetId:crypto.randomUUID(),startTime:0,duration:1,role:'main',src:'https://attacker.test/a.mp4'}).success).toBe(false);
  });
  it('keeps simulation events and interaction preview inputs strict',()=>{
    const projectId='11111111-1111-4111-8111-111111111111';
    expect(mcpInputSchemas.mcp_simulate_playthrough.safeParse({projectId,expectedRevision:0,steps:[{type:'advance',sceneId:'scene-1',toTime:1,unexpected:true}]}).success).toBe(false);
    expect(mcpInputSchemas.mcp_simulate_playthrough.safeParse({projectId,expectedRevision:0,steps:[{type:'resolve_interaction',sceneId:'scene-1',interactionId:'button-1',outcome:'success',atTime:1}]}).success).toBe(false);
    expect(mcpInputSchemas.mcp_get_preview.safeParse({projectId,expectedRevision:0,interactionId:'button-1'}).success).toBe(false);
    expect(mcpInputSchemas.mcp_get_preview.safeParse({projectId,expectedRevision:0,sceneId:'scene-1',interactionId:'button-1'}).success).toBe(true);
  });
});
