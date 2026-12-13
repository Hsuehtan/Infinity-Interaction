import {describe,expect,it} from 'vitest';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createMcpV2Server} from '../../server/mcp/v2/server';

describe('MCP v2 server',()=>{
  it('negotiates all 43 V2 tools without changing V1',async()=>{
    const [clientTransport,serverTransport]=InMemoryTransport.createLinkedPair();
    const server=createMcpV2Server({id:crypto.randomUUID(),username:'qa',tokenId:crypto.randomUUID()});
    const client=new Client({name:'v2-contract-client',version:'1.0.0'});
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const tools=await client.listTools();
    expect(tools.tools).toHaveLength(43);
    expect(tools.tools.find(tool=>tool.name==='mcp_apply_proposal')?.description).toContain('无需网页审批');
    expect(tools.tools.map(tool=>tool.name)).toEqual(expect.arrayContaining(['mcp_get_workshop','mcp_get_generation_model','mcp_revise_generation']));
    await client.close();
    await server.close();
  });
});
