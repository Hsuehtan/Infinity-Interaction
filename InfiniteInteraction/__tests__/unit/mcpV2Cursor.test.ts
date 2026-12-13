import {describe,expect,it} from 'vitest';
import {cursorScopeV2,generationCursorV2,modelCursorV2,proposalCursorV2,readGenerationCursorV2,readModelCursorV2,readProposalCursorV2} from '../../server/mcp/v2/cursor';

describe('MCP V2 bound cursors',()=>{
  it('binds model cursors to filters and catalog snapshot',()=>{
    const scope=cursorScopeV2({userId:'u',projectId:'p',outputKind:'video'});
    const cursor=modelCursorV2(scope,'a'.repeat(64),20);
    expect(readModelCursorV2(cursor,scope,'a'.repeat(64))).toBe(20);
    expect(()=>readModelCursorV2(cursor,cursorScopeV2({userId:'other'}),'a'.repeat(64))).toThrowError();
    expect(()=>readModelCursorV2(cursor,scope,'b'.repeat(64))).toThrowError();
  });

  it('round-trips a generation keyset cursor and rejects another scope',()=>{
    const scope=cursorScopeV2({userId:'u',projectId:'p',state:'active'});
    const key={createdAt:'2026-10-16T12:00:00.000Z',requestId:'11111111-1111-4111-8111-111111111111',version:2};
    const cursor=generationCursorV2(scope,key);
    expect(readGenerationCursorV2(cursor,scope)).toEqual(key);
    expect(()=>readGenerationCursorV2(cursor,cursorScopeV2({userId:'u',projectId:'p',state:'failed'}))).toThrowError();
  });

  it('binds proposal keyset cursors to the owner and filters',()=>{
    const scope=cursorScopeV2({userId:'u',projectId:'p',status:'pending',kind:'generation_submit'});
    const key={createdAt:'2026-10-16T12:00:00.000Z',proposalId:'22222222-2222-4222-8222-222222222222'};
    const cursor=proposalCursorV2(scope,key);
    expect(readProposalCursorV2(cursor,scope)).toEqual(key);
    expect(()=>readProposalCursorV2(cursor,cursorScopeV2({userId:'u2',projectId:'p',status:'pending',kind:'generation_submit'}))).toThrowError();
  });
});
