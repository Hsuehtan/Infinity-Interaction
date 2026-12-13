import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestClipFrame, type FrameExtractionOperation } from '../../app/infinite/frame-extraction-client';
const operation=():FrameExtractionOperation=>({commandId:'command',projectId:'project',nodeId:'node',clipId:'clip',edge:'last'});
afterEach(()=>{vi.unstubAllGlobals();});
describe('frame extraction save and retry',()=>{
  it('stops before extraction when saving fails or the project changes',async()=>{
    const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
    await expect(requestClipFrame(operation(),{flush:async()=>false,current:()=>({id:'project',revision:1}),dirty:()=>false})).rejects.toThrow('保存');
    await expect(requestClipFrame(operation(),{flush:async()=>true,current:()=>({id:'other',revision:1}),dirty:()=>false})).rejects.toThrow('改变');
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('retries a lost response with the identical operation and saved revision',async()=>{
    const fetcher=vi.fn().mockRejectedValueOnce(new Error('lost')).mockResolvedValueOnce(Response.json({asset:{id:'image'}}));vi.stubGlobal('fetch',fetcher);
    const input=operation(),ports={flush:vi.fn(async()=>true),current:()=>({id:'project',revision:7}),dirty:()=>false};
    await expect(requestClipFrame(input,ports)).rejects.toThrow();
    await expect(requestClipFrame(input,{...ports,current:()=>({id:'project',revision:8})})).resolves.toEqual({asset:{id:'image'}});
    expect(ports.flush).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][1].body).toBe(fetcher.mock.calls[1][1].body);
    expect(JSON.parse(fetcher.mock.calls[1][1].body).baseRevision).toBe(7);
  });
});
