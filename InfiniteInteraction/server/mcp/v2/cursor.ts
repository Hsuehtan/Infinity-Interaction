import {AppError,requireCondition} from '../../errors';
import {hashCanonicalV2} from './preflight';

type ModelCursor={v:1;kind:'models';scope:string;snapshot:string;offset:number};
type GenerationCursor={v:1;kind:'generations';scope:string;after:{createdAt:string;requestId:string;version:number}};
type ProposalCursor={v:1;kind:'proposals';scope:string;after:{createdAt:string;proposalId:string}};

function decode(value:string):unknown{
  try{return JSON.parse(Buffer.from(value,'base64url').toString('utf8'));}
  catch{throw new AppError(400,'INVALID_CURSOR','分页游标无效。');}
}
function encode(value:ModelCursor|GenerationCursor|ProposalCursor){return Buffer.from(JSON.stringify(value),'utf8').toString('base64url');}
export function cursorScopeV2(value:unknown){return hashCanonicalV2(value);}

export function modelCursorV2(scope:string,snapshot:string,offset:number){
  return encode({v:1,kind:'models',scope,snapshot,offset});
}
export function readModelCursorV2(value:string,scope:string,snapshot:string){
  const parsed=decode(value) as Partial<ModelCursor>;
  requireCondition(parsed?.v===1&&parsed.kind==='models'&&parsed.scope===scope&&Number.isInteger(parsed.offset)&&Number(parsed.offset)>=0,400,'INVALID_CURSOR','分页游标无效或不属于当前筛选条件。');
  requireCondition(parsed.snapshot===snapshot,409,'SNAPSHOT_CHANGED','模型目录已经变化，请从第一页重新查询。');
  return Number(parsed.offset);
}

export type GenerationCursorKey={createdAt:string;requestId:string;version:number};
export function generationCursorV2(scope:string,after:GenerationCursorKey){return encode({v:1,kind:'generations',scope,after});}
export function readGenerationCursorV2(value:string,scope:string):GenerationCursorKey{
  const parsed=decode(value) as Partial<GenerationCursor>;
  const after=parsed?.after;
  requireCondition(parsed?.v===1&&parsed.kind==='generations'&&parsed.scope===scope&&after&&typeof after.createdAt==='string'&&typeof after.requestId==='string'&&Number.isInteger(after.version)&&Number(after.version)>0,400,'INVALID_CURSOR','分页游标无效或不属于当前筛选条件。');
  requireCondition(Number.isFinite(new Date(after.createdAt).getTime()),400,'INVALID_CURSOR','分页游标时间无效。');
  return after as GenerationCursorKey;
}

export type ProposalCursorKey={createdAt:string;proposalId:string};
export function proposalCursorV2(scope:string,after:ProposalCursorKey){return encode({v:1,kind:'proposals',scope,after});}
export function readProposalCursorV2(value:string,scope:string):ProposalCursorKey{
  const parsed=decode(value) as Partial<ProposalCursor>;
  const after=parsed?.after;
  requireCondition(parsed?.v===1&&parsed.kind==='proposals'&&parsed.scope===scope&&after&&typeof after.createdAt==='string'&&typeof after.proposalId==='string',400,'INVALID_CURSOR','分页游标无效或不属于当前筛选条件。');
  requireCondition(Number.isFinite(new Date(after.createdAt).getTime()),400,'INVALID_CURSOR','分页游标时间无效。');
  return after as ProposalCursorKey;
}
