import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {assertMcpV2PreflightReady,createPreflightV2,hashCanonicalV2,hashEstimateV2,verifyPreflightV2} from '../../server/mcp/v2/preflight';

const original=process.env.MCP_PREFLIGHT_SIGNING_KEY;
beforeEach(()=>{process.env.MCP_PREFLIGHT_SIGNING_KEY='test-only-preflight-signing-key-with-at-least-32-bytes';});
afterEach(()=>{if(original===undefined)delete process.env.MCP_PREFLIGHT_SIGNING_KEY;else process.env.MCP_PREFLIGHT_SIGNING_KEY=original;});

describe('MCP V2 preflight proof',()=>{
  it('hashes object key order identically and preserves array order',()=>{
    expect(hashCanonicalV2({b:2,a:{d:4,c:3}})).toBe(hashCanonicalV2({a:{c:3,d:4},b:2}));
    expect(hashCanonicalV2({values:[1,2]})).not.toBe(hashCanonicalV2({values:[2,1]}));
  });

  it('excludes dynamic expiry and notices from the estimate identity',()=>{
    const base={mode:'estimate_only',status:'ready',currency:'CNY',exactMicroYuan:1200000,breakdown:{base:1200000},ruleVersion:'v2',basis:{seconds:8}};
    expect(hashEstimateV2({...base,expiresAt:'2026-10-16T10:00:00.000Z',notice:'first'}))
      .toBe(hashEstimateV2({...base,expiresAt:'2026-10-16T10:05:00.000Z',notice:'second'}));
    expect(hashEstimateV2({mode:'none',status:'not_applicable',notice:'a'}))
      .toBe(hashEstimateV2({mode:'none',status:'not_applicable',notice:'b'}));
  });

  it('binds the signed proof to user, project and all three hashes',()=>{
    const fields={inputHash:'a'.repeat(64),dependencyHash:'b'.repeat(64),estimateHash:'c'.repeat(64)};
    const proof=createPreflightV2('user-1','11111111-1111-4111-8111-111111111111',fields,1_000_000);
    expect(verifyPreflightV2('user-1','11111111-1111-4111-8111-111111111111',proof,1_000_001)).toEqual(fields);
    expect(()=>verifyPreflightV2('user-2','11111111-1111-4111-8111-111111111111',proof,1_000_001)).toThrowError();
    expect(()=>verifyPreflightV2('user-1','22222222-2222-4222-8222-222222222222',proof,1_000_001)).toThrowError();
    expect(()=>verifyPreflightV2('user-1','11111111-1111-4111-8111-111111111111',{...proof,inputHash:'d'.repeat(64)},1_000_001)).toThrowError();
  });

  it('expires after no more than ten minutes and rejects a missing short key',()=>{
    const fields={inputHash:'a'.repeat(64),dependencyHash:'b'.repeat(64),estimateHash:'c'.repeat(64)};
    const proof=createPreflightV2('user-1','11111111-1111-4111-8111-111111111111',fields,1_000_000);
    expect(new Date(proof.validUntil).getTime()).toBe(1_600_000);
    expect(()=>verifyPreflightV2('user-1','11111111-1111-4111-8111-111111111111',proof,1_600_001)).toThrowError();
    process.env.MCP_PREFLIGHT_SIGNING_KEY='too-short';
    expect(()=>assertMcpV2PreflightReady()).toThrowError();
    expect(()=>createPreflightV2('user-1','11111111-1111-4111-8111-111111111111',fields,1_000_000)).toThrowError();
  });
});
