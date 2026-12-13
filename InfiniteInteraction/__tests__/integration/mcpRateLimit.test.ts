import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import {provisionUser,type Actor} from '../../server/auth';
import {database} from '../../server/db';
import {acquireMcpLimit,mcpRateLimitConfig} from '../../server/mcp/rate-limit';

let actor:Actor;
const names=['MCP_READ_RATE_LIMIT','MCP_WRITE_RATE_LIMIT','MCP_MEDIA_RATE_LIMIT','MCP_MEDIA_CONCURRENT'] as const;
const old=Object.fromEntries(names.map(name=>[name,process.env[name]]));

beforeAll(async()=>{actor=await provisionUser(`mcp-rate-${randomUUID()}`,randomUUID());});
afterAll(async()=>{if(actor)await database().query('DELETE FROM users WHERE id=$1',[actor.id]);for(const name of names){if(old[name]===undefined)delete process.env[name];else process.env[name]=old[name];}await database().end();});

describe('PostgreSQL-backed MCP rate limits',()=>{
  it('uses the specified default limits',()=>{
    for(const name of names)delete process.env[name];
    expect(mcpRateLimitConfig()).toEqual({readPerMinute:60,writePerMinute:10,mediaPerMinute:6,mediaConcurrent:2});
  });

  it('atomically enforces a shared write window and returns retry guidance',async()=>{
    process.env.MCP_WRITE_RATE_LIMIT='2';
    await(await acquireMcpLimit(actor.id,'mcp_prepare_generation'))();
    await(await acquireMcpLimit(actor.id,'mcp_revise_generation'))();
    await expect(acquireMcpLimit(actor.id,'mcp_apply_proposal')).rejects.toMatchObject({code:'RATE_LIMITED',nextAction:'retry_same_request',retryAfterMs:expect.any(Number)});
    expect((await database().query("SELECT request_count FROM mcp_rate_windows WHERE user_id=$1 AND bucket='write'",[actor.id])).rows[0].request_count).toBe(2);
    await database().query("UPDATE mcp_rate_windows SET window_started=now()-interval '61 seconds' WHERE user_id=$1 AND bucket='write'",[actor.id]);
    await(await acquireMcpLimit(actor.id,'mcp_apply_proposal'))();
  });

  it('uses expiring PostgreSQL leases for media concurrency',async()=>{
    process.env.MCP_MEDIA_RATE_LIMIT='6';process.env.MCP_MEDIA_CONCURRENT='2';
    const releaseA=await acquireMcpLimit(actor.id,'mcp_inspect_asset'),releaseB=await acquireMcpLimit(actor.id,'mcp_inspect_asset');
    await expect(acquireMcpLimit(actor.id,'mcp_inspect_asset')).rejects.toMatchObject({code:'RATE_LIMITED',retryAfterMs:1000});
    expect(Number((await database().query('SELECT count(*) n FROM mcp_media_leases WHERE user_id=$1',[actor.id])).rows[0].n)).toBe(2);
    await releaseA();const releaseC=await acquireMcpLimit(actor.id,'mcp_inspect_asset');
    await releaseB();await releaseC();
    expect(Number((await database().query('SELECT count(*) n FROM mcp_media_leases WHERE user_id=$1',[actor.id])).rows[0].n)).toBe(0);
  });
});
