import {afterEach,describe,expect,it,vi} from 'vitest';
import {writeMcpAudit} from '../../server/mcp/audit';

afterEach(()=>{vi.restoreAllMocks();});

describe('MCP structured audit log',()=>{
  it('records safe identities and replay state without sensitive request content',()=>{
    const info=vi.spyOn(console,'info').mockImplementation(()=>{});
    writeMcpAudit({apiVersion:'2',traceId:'trace-1',userId:'user-1',tool:'mcp_prepare_generation',durationMs:12,outcome:'success',replayed:true,data:{projectId:'project-1',requestId:'request-1',version:2,status:'pending',prompt:'private prompt',token:'secret bearer',providerResponse:{raw:'secret'}}});
    const serialized=String(info.mock.calls[0][0]);
    expect(JSON.parse(serialized)).toMatchObject({event:'mcp_tool',apiVersion:'2',traceId:'trace-1',userId:'user-1',source:'mcp',tool:'mcp_prepare_generation',outcome:'success',durationMs:12,replayed:true,projectId:'project-1',requestId:'request-1',requestVersion:2,status:'pending'});
    expect(serialized).not.toContain('private prompt');
    expect(serialized).not.toContain('secret bearer');
    expect(serialized).not.toContain('providerResponse');
  });
});
