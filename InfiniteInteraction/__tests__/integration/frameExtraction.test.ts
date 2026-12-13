import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { database } from '../../server/db';
import { provisionUser, type Actor } from '../../server/auth';
import { createProject, executeCommand, getProject } from '../../server/projects';
import { createUpload, receiveUpload, readAsset, assetContent, updateAsset } from '../../server/assets';
import { processNextMedia } from '../../server/media-worker';
import * as storage from '../../server/storage';
import * as frames from '../../server/video-frames';
import { extractClipFrame } from '../../server/frame-extraction';
import { createMediaClipFromTimelineAsset, ensureNodeTimeline, insertTimelineClip } from '../../app/_features/node-timeline';

let owner:Actor, stranger:Actor, projectId:string, foreignId:string, assetId:string;
const nodeId='frame-scene',clipId='frame-clip';let revision:number;
const input=()=>({commandId:randomUUID(),nodeId,clipId,baseRevision:revision,edge:'first' as const});
beforeAll(async()=>{
  owner=await provisionUser(`frame-${randomUUID()}`,`Password-${randomUUID()}`);stranger=await provisionUser(`frame-${randomUUID()}`,`Password-${randomUUID()}`);
  projectId=(await createProject(owner,'抽帧集成测试')).id;foreignId=(await createProject(owner,'隔离素材')).id;
  const bytes=await readFile('__tests__/fixtures/media/test-motion.mp4');assetId=randomUUID();
  await createUpload(owner,projectId,{id:assetId,name:'源视频.mp4',size:bytes.length,mime:'video/mp4'});
  await receiveUpload(owner,projectId,assetId,new Request('http://localhost/upload',{method:'PUT',body:new Uint8Array(bytes)}));await processNextMedia();
  let project=await executeCommand(owner,projectId,{commandId:randomUUID(),baseRevision:0,action:'edit',operations:[{type:'scene.create',id:nodeId,kind:'start',title:'取帧',position:{x:0,y:0}}]});
  const asset=(await getProject(owner,projectId)).assets.find(a=>a.id===assetId)!;
  const clip={...createMediaClipFromTimelineAsset({type:'video',src:asset.path,name:'镜头 A',assetId,startTime:0,metadata:asset.metadata}),id:clipId,duration:1,sourceStart:0.5,sourceDuration:1};
  const timeline=insertTimelineClip({timeline:ensureNodeTimeline(project.graph.nodes[0].data.timeline),clip});
  project=await executeCommand(owner,projectId,{commandId:randomUUID(),baseRevision:project.revision,action:'edit',operations:[{type:'timeline.replace',id:nodeId,timeline}]});revision=project.revision;
});
afterAll(async()=>{
  vi.restoreAllMocks();
  for(const id of [projectId,foreignId].filter(Boolean)){
    const {rows}=await database().query('SELECT storage_key FROM assets WHERE project_id=$1',[id]);await Promise.all(rows.map(r=>storage.deleteMedia(r.storage_key)));
    await database().query('DELETE FROM asset_commands WHERE project_id=$1',[id]);await database().query('DELETE FROM commands WHERE project_id=$1',[id]);
    await database().query('DELETE FROM assets WHERE project_id=$1',[id]);await database().query('DELETE FROM projects WHERE id=$1',[id]);
  }
  for(const actor of [owner,stranger].filter(Boolean))await database().query('DELETE FROM users WHERE id=$1',[actor.id]);await database().end();
});
describe('clip frame extraction with PostgreSQL and private storage',()=>{
  it('adds ordinary ready images without changing the timeline, revision or generation tasks',async()=>{
    const before=await getProject(owner,projectId),command=input();
    const result=await extractClipFrame(owner,projectId,command);
    expect(result.asset).toMatchObject({name:'镜头 A-首帧.png',type:'image',status:'ready',metadata:{mime:'image/png',width:640,height:360,extraction:{sourceAssetId:assetId,clipId,edge:'first',sourceTime:0.5}}});
    const content=await assetContent(owner,projectId,result.asset.id,null);expect(content.headers.get('Content-Type')).toBe('image/png');
    expect((await content.arrayBuffer()).byteLength).toBeGreaterThan(0);
    expect(await extractClipFrame(owner,projectId,command)).toEqual(result);
    const after=await getProject(owner,projectId);expect(after.graph).toEqual(before.graph);expect(after.revision).toBe(before.revision);
    expect(after.assets.some(a=>a.id===result.asset.id)).toBe(true);
    expect((await database().query('SELECT count(*) n FROM generation_jobs WHERE project_id=$1',[projectId])).rows[0].n).toBe('0');
    await updateAsset(owner,projectId,result.asset.id,{commandId:randomUUID(),action:'rename',name:'可重命名图片.png'});
    const last=await extractClipFrame(owner,projectId,{...input(),edge:'last'});expect(last.asset.name).toBe('镜头 A-尾帧.png');
    expect(Number((last.asset.metadata?.extraction as {sourceTime:number}).sourceTime)).toBeLessThan(1.5);
  });
  it('rejects cross-owner, cross-project, missing clip and stale revision requests',async()=>{
    await expect(extractClipFrame(stranger,projectId,input())).rejects.toMatchObject({code:'PROJECT_NOT_FOUND'});
    await expect(extractClipFrame(owner,foreignId,{...input(),baseRevision:0})).rejects.toMatchObject({code:'VIDEO_CLIP_REQUIRED'});
    await expect(extractClipFrame(owner,projectId,{...input(),clipId:'missing'})).rejects.toMatchObject({code:'VIDEO_CLIP_REQUIRED'});
    await expect(extractClipFrame(owner,projectId,{...input(),baseRevision:0})).rejects.toMatchObject({code:'REVISION_CONFLICT'});
    // Simulate legacy/corrupt cross-project references that bypass current command validation.
    await database().query('UPDATE assets SET project_id=$2 WHERE id=$1',[assetId,foreignId]);
    try {await expect(extractClipFrame(owner,projectId,input())).rejects.toMatchObject({code:'ASSET_UNAVAILABLE'});}
    finally {await database().query('UPDATE assets SET project_id=$2 WHERE id=$1',[assetId,projectId]);}
  });
  it('rejects unready and archived source media',async()=>{
    await database().query("UPDATE assets SET status='failed' WHERE id=$1",[assetId]);
    try {await expect(extractClipFrame(owner,projectId,input())).rejects.toMatchObject({code:'ASSET_UNAVAILABLE'});}
    finally {await database().query("UPDATE assets SET status='ready' WHERE id=$1",[assetId]);}
    await database().query('UPDATE assets SET archived_at=now() WHERE id=$1',[assetId]);
    try {await expect(extractClipFrame(owner,projectId,input())).rejects.toMatchObject({code:'ASSET_UNAVAILABLE'});}
    finally {await database().query('UPDATE assets SET archived_at=NULL WHERE id=$1',[assetId]);}
  });
  it('does not duplicate concurrent requests and rejects changed input for a reused identifier',async()=>{
    const command=input(),results=await Promise.allSettled([extractClipFrame(owner,projectId,command),extractClipFrame(owner,projectId,command)]);
    expect(results.some(r=>r.status==='fulfilled')).toBe(true);
    const repeated=await extractClipFrame(owner,projectId,command);
    for(const result of results)if(result.status==='fulfilled')expect(result.value.asset.id).toBe(repeated.asset.id);
    expect((await database().query('SELECT count(*) n FROM asset_commands WHERE project_id=$1 AND command_id=$2',[projectId,command.commandId])).rows[0].n).toBe('1');
    await expect(extractClipFrame(owner,projectId,{...command,edge:'last'})).rejects.toMatchObject({code:'IDEMPOTENCY_CONFLICT'});
  });
  it('rolls back storage failures and permits the same operation to retry',async()=>{
    const command=input(),before=await getProject(owner,projectId);
    const failed=vi.spyOn(storage,'putMedia').mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(extractClipFrame(owner,projectId,command)).rejects.toMatchObject({code:'FRAME_EXTRACTION_FAILED'});failed.mockRestore();
    expect((await getProject(owner,projectId)).assets).toHaveLength(before.assets.length);
    const result=await extractClipFrame(owner,projectId,command);expect((await readAsset(owner,projectId,result.asset.id)).status).toBe('ready');
  });
  it('cleans up when processing fails or the project changes during extraction',async()=>{
    const failed=vi.spyOn(frames,'extractVideoFrame').mockRejectedValueOnce(new Error('decoder timeout'));
    await expect(extractClipFrame(owner,projectId,input())).rejects.toMatchObject({code:'FRAME_EXTRACTION_FAILED'});failed.mockRestore();
    const original=frames.extractVideoFrame;
    const changed=vi.spyOn(frames,'extractVideoFrame').mockImplementationOnce(async(...args)=>{
      const result=await original(...args);
      const next=await executeCommand(owner,projectId,{commandId:randomUUID(),baseRevision:revision,action:'edit',operations:[{type:'project.rename',title:'处理中已编辑'}]});revision=next.revision;return result;
    });
    const before=(await getProject(owner,projectId)).assets.length;
    await expect(extractClipFrame(owner,projectId,input())).rejects.toMatchObject({code:'REVISION_CONFLICT'});changed.mockRestore();
    expect((await getProject(owner,projectId)).assets).toHaveLength(before);
  });
});
