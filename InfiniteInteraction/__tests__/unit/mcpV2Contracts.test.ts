import {describe,expect,it} from 'vitest';
import {MCP_TOOL_NAMES} from '../../shared/mcp-contracts';
import {
  MCP_API_VERSION_V2,
  MCP_V2_TOOL_NAMES,
  generationInputSchemaV2,
  mcpInputSchemasV2,
  mcpFailureSchemaV2,
  mcpOutputSchemasV2,
  preflightSchemaV2,
} from '../../shared/mcp-contracts-v2';

const projectId='11111111-1111-4111-8111-111111111111';
const modelId='22222222-2222-4222-8222-222222222222';
const assetId='33333333-3333-4333-8333-333333333333';
const refKey='44444444-4444-4444-8444-444444444444';
const idempotencyKey='55555555-5555-4555-8555-555555555555';
const requestId='66666666-6666-4666-8666-666666666666';

const input={
  projectId,
  modelId,
  modelVersion:1,
  providerVersion:1,
  outputKind:'video' as const,
  mode:'image_to_video',
  prompt:'让港口灯塔在风暴中重新点亮',
  parameters:{duration:5,withAudio:true},
  media:[{assetId,role:'first_frame' as const,refKey,alias:'起始帧'}],
  referenceSelections:[{referenceId:'scene:harbor',assetId,refKey}],
};

const preflight={
  inputHash:'a'.repeat(64),
  dependencyHash:'b'.repeat(64),
  estimateHash:'c'.repeat(64),
  validUntil:'2026-10-16T08:00:00.000Z',
  proof:'v1.signature',
};

describe('MCP v2 contracts',()=>{
  it('retains all V1 tools and adds the workshop and achievement V2 tools',()=>{
    expect(MCP_API_VERSION_V2).toBe('2');
    expect(MCP_V2_TOOL_NAMES).toHaveLength(43);
    expect(new Set(MCP_V2_TOOL_NAMES).size).toBe(43);
    expect(MCP_TOOL_NAMES.every(name=>MCP_V2_TOOL_NAMES.includes(name))).toBe(true);
    expect(MCP_V2_TOOL_NAMES.filter(name=>!MCP_TOOL_NAMES.includes(name as never))).toEqual([
      'mcp_put_interaction_package','mcp_get_checkpoint_policy','mcp_list_interaction_packages','mcp_get_interaction_package','mcp_list_achievements','mcp_list_achievement_components','mcp_get_achievement_component',
      'mcp_get_workshop',
      'mcp_get_generation_model',
      'mcp_revise_generation',
    ]);
    expect(Object.keys(mcpInputSchemasV2).sort()).toEqual([...MCP_V2_TOOL_NAMES].sort());
    expect(Object.keys(mcpOutputSchemasV2).sort()).toEqual([...MCP_V2_TOOL_NAMES].sort());
  });

  it('requires stable reference keys and scalar-only model parameters',()=>{
    expect(generationInputSchemaV2.safeParse(input).success).toBe(true);
    expect(generationInputSchemaV2.safeParse({...input,prompt:` ${'a'.repeat(7001)} `}).success).toBe(false);
    expect(generationInputSchemaV2.safeParse({...input,parameters:{nested:{unsafe:true}}}).success).toBe(false);
    expect(generationInputSchemaV2.safeParse({...input,media:[{assetId,role:'first_frame'}]}).success).toBe(false);
    expect(generationInputSchemaV2.safeParse({...input,referenceSelections:[{referenceId:'scene:harbor',assetId}]}).success).toBe(false);
    expect(generationInputSchemaV2.safeParse({...input,unexpected:'escape'}).success).toBe(false);
  });

  it('uses a nested input and signed preflight for prepare and revise',()=>{
    expect(preflightSchemaV2.safeParse(preflight).success).toBe(true);
    expect(mcpInputSchemasV2.mcp_prepare_generation.safeParse({idempotencyKey,input,expectedPreflight:preflight}).success).toBe(true);
    expect(mcpInputSchemasV2.mcp_prepare_generation.safeParse({...input,idempotencyKey,expectedInputHash:'a'.repeat(64)}).success).toBe(false);
    expect(mcpInputSchemasV2.mcp_revise_generation.safeParse({idempotencyKey,projectId,requestId,baseVersion:1,input,expectedPreflight:preflight}).success).toBe(true);
  });

  it('publishes strict V2 success and failure envelopes',()=>{
    const success={ok:true,data:{projectId},warnings:[],meta:{apiVersion:'2',traceId:crypto.randomUUID()}};
    const failure={ok:false,error:{code:'INVALID_ARGUMENT',message:'参数错误',retryable:false,nextAction:'correct_input'},meta:{apiVersion:'2',traceId:crypto.randomUUID()}};
    expect(mcpOutputSchemasV2.mcp_get_workshop.safeParse(success).success).toBe(false);
    expect(mcpOutputSchemasV2.mcp_get_workshop.safeParse(failure).success).toBe(false);
    expect(mcpFailureSchemaV2.safeParse(failure).success).toBe(true);
    expect(mcpOutputSchemasV2.mcp_get_workshop.safeParse({...failure,debug:{sql:'secret'}}).success).toBe(false);
  });
});
