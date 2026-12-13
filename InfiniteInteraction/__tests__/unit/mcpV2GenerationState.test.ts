import {describe,expect,it} from 'vitest';
import {projectGenerationStateV2} from '../../server/mcp/v2/generation-state';

describe('MCP V2 generation state projection',()=>{
  it.each(['pending','approved'])('directs %s proposals to apply without a browser review',proposalStatus=>{
    expect(projectGenerationStateV2({requestStatus:'pending',job:null,proposalStatus,resultReady:false})).toMatchObject({state:'pending_confirmation',nextAction:'apply_proposal'});
  });

  it('never presents an uncertain submission or missing result as success',()=>{
    expect(projectGenerationStateV2({requestStatus:'submitted',job:null,proposalStatus:'applied',resultReady:false}).state).toBe('needs_attention');
    expect(projectGenerationStateV2({requestStatus:'submitted',job:{status:'submit_unknown'},proposalStatus:'applied',resultReady:false}).state).toBe('needs_attention');
    expect(projectGenerationStateV2({requestStatus:'submitted',job:{status:'succeeded'},proposalStatus:'applied',resultReady:false}).state).toBe('needs_attention');
  });

  it('exposes successful, active and inactive states with safe next actions',()=>{
    expect(projectGenerationStateV2({requestStatus:'submitted',job:{status:'succeeded'},proposalStatus:'applied',resultReady:true})).toMatchObject({state:'succeeded',nextAction:'inspect_result'});
    expect(projectGenerationStateV2({requestStatus:'submitted',job:{status:'running'},proposalStatus:'applied',resultReady:false})).toMatchObject({state:'active',nextAction:'poll',pollAfterMs:5000});
    expect(projectGenerationStateV2({requestStatus:'superseded',job:null,proposalStatus:'stale',resultReady:false})).toMatchObject({state:'inactive',nextAction:'none'});
  });

  it('distinguishes recoverable ingest failures from safe regeneration',()=>{
    expect(projectGenerationStateV2({requestStatus:'submitted',job:{status:'failed',errorCode:'GENERIC_INGEST_FAILED',hasProviderResult:true},proposalStatus:'applied',resultReady:false})).toMatchObject({state:'needs_attention',nextAction:'retry_ingest'});
    expect(projectGenerationStateV2({requestStatus:'submitted',job:{status:'failed',errorCode:'PROVIDER_FAILED',hasProviderResult:false},proposalStatus:'applied',resultReady:false})).toMatchObject({state:'failed',nextAction:'prepare_regeneration'});
  });
});
