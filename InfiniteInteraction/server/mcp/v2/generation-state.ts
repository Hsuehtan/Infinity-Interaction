type Input={requestStatus:string;job:null|{status:string;errorCode?:string|null;hasProviderResult?:boolean};proposalStatus:string|null;resultReady:boolean};
export type GenerationStateV2='pending_confirmation'|'active'|'succeeded'|'failed'|'cancelled'|'needs_attention'|'inactive';
export type GenerationNextActionV2='open_review'|'apply_proposal'|'poll'|'retry_ingest'|'prepare_regeneration'|'inspect_result'|'open_workshop'|'none';

export function projectGenerationStateV2(input:Input):{state:GenerationStateV2;nextAction:GenerationNextActionV2;pollAfterMs:number|null;issueCode:string|null}{
  const status=input.job?.status;
  if(status&&!['queued','preparing','submitting','submit_unknown','running','ingesting','succeeded','failed','cancel_requested','cancelled'].includes(status))return{state:'needs_attention',nextAction:'open_workshop',pollAfterMs:null,issueCode:'GENERATION_STATE_UNSUPPORTED'};
  if(['submit_unknown','cancel_requested'].includes(status??'')||input.requestStatus==='submitted'&&!input.job)return{state:'needs_attention',nextAction:'open_workshop',pollAfterMs:null,issueCode:'GENERATION_RESULT_UNKNOWN'};
  if(status==='succeeded'&&!input.resultReady)return{state:'needs_attention',nextAction:'open_workshop',pollAfterMs:null,issueCode:'GENERATION_RESULT_UNAVAILABLE'};
  if(status==='succeeded')return{state:'succeeded',nextAction:'inspect_result',pollAfterMs:null,issueCode:null};
  if(status==='failed'&&input.job?.hasProviderResult&&['RESULT_INGEST_FAILED','IMAGE_RESULT_INGEST_FAILED','GENERIC_INGEST_FAILED'].includes(input.job.errorCode??''))return{state:'needs_attention',nextAction:'retry_ingest',pollAfterMs:null,issueCode:input.job.errorCode??'RESULT_INGEST_FAILED'};
  if(status==='failed')return{state:'failed',nextAction:'prepare_regeneration',pollAfterMs:null,issueCode:input.job?.errorCode??null};
  if(status==='cancelled'||!input.job&&input.requestStatus==='cancelled')return{state:'cancelled',nextAction:'none',pollAfterMs:null,issueCode:null};
  if(['queued','preparing','submitting','running','ingesting'].includes(status??''))return{state:'active',nextAction:'poll',pollAfterMs:5000,issueCode:null};
  if(!input.job&&['superseded','expired'].includes(input.requestStatus))return{state:'inactive',nextAction:'none',pollAfterMs:null,issueCode:null};
  if(!input.job&&input.requestStatus==='pending'&&['rejected','cancelled','expired','stale','invalidated'].includes(input.proposalStatus??''))return{state:'inactive',nextAction:'none',pollAfterMs:null,issueCode:null};
  if(!input.job&&input.requestStatus==='pending')return{state:'pending_confirmation',nextAction:['pending','approved'].includes(input.proposalStatus??'')?'apply_proposal':'open_workshop',pollAfterMs:null,issueCode:null};
  return{state:'needs_attention',nextAction:'open_workshop',pollAfterMs:null,issueCode:'GENERATION_STATE_INCONSISTENT'};
}
