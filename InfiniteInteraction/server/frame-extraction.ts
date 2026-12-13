import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import type { Actor } from './auth';
import { assetView, mediaLimits, type AssetRow } from './assets';
import { database, transaction } from './db';
import { AppError, requireCondition } from './errors';
import { deleteMedia, getMedia, putMedia } from './storage';
import { probeMedia } from './media-probe';
import { extractVideoFrame } from './video-frames';
import type { ProjectDocument } from '../app/infinite/model';

const inputSchema = z.object({ commandId: z.uuid(), nodeId: z.string().min(1).max(100), clipId: z.string().min(1).max(100),
  baseRevision: z.number().int().nonnegative(), edge: z.enum(['first','last']) }).strict();
let active = 0;
export async function extractClipFrame(actor: Actor, projectId: string, input: unknown) {
  const parsed = inputSchema.safeParse(input);
  requireCondition(parsed.success, 400, 'INVALID_FRAME_REQUEST', '抽帧请求格式不正确。');
  const data = parsed.data, hash = createHash('sha256').update(JSON.stringify({ action: 'extract-frame', ...data })).digest('hex');
  requireCondition(active < 2, 429, 'FRAME_EXTRACTION_BUSY', '正在处理其他视频，请稍后重试。');
  active++;
  let directory: string | undefined, storedKey: string | undefined, resultId: string | undefined;
  try {
    return await transaction(async client => {
      const { rows: [project] } = await client.query<{document: ProjectDocument; revision: number}>(
        'SELECT document,revision FROM projects WHERE id=$1 AND owner_id=$2', [projectId,actor.id]);
      requireCondition(project,404,'PROJECT_NOT_FOUND','项目不存在或没有访问权限。');
      const lock = await client.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) acquired',[`frame:${projectId}:${data.commandId}`]);
      requireCondition(lock.rows[0].acquired,409,'FRAME_EXTRACTION_BUSY','此抽帧操作仍在处理中，请稍后重试。');
      const { rows: [prior] } = await client.query('SELECT request_hash,response FROM asset_commands WHERE project_id=$1 AND command_id=$2',[projectId,data.commandId]);
      if(prior){requireCondition(prior.request_hash===hash,409,'IDEMPOTENCY_CONFLICT','相同操作标识不能用于不同抽帧请求。');return prior.response as {asset: ReturnType<typeof assetView>};}
      requireCondition(project.revision===data.baseRevision,409,'REVISION_CONFLICT','项目已更新，请重新打开片段菜单后重试。');
      const node = project.document.graph.nodes.find(item=>item.id===data.nodeId);
      const clip = node?.data.timeline?.tracks.flatMap(track=>track.clips).find(item=>item.id===data.clipId);
      requireCondition(clip?.type==='video' && clip.assetId,400,'VIDEO_CLIP_REQUIRED','请选择有效的视频片段。');
      const { rows: [source] } = await client.query<AssetRow>('SELECT * FROM assets WHERE id=$1 AND project_id=$2 AND archived_at IS NULL',[clip.assetId,projectId]);
      requireCondition(source?.type==='video'&&source.status==='ready'&&source.content_hash,409,'ASSET_UNAVAILABLE','源视频尚未就绪或已不可用。');
      const expected=Number(source.expected_bytes);
      requireCondition(expected>0&&expected<=mediaLimits().maxBytes,413,'FILE_TOO_LARGE','源视频超过处理大小限制。');
      directory=await mkdtemp(join(tmpdir(),'ii-frame-'));
      const path=join(directory,'source'), output=join(directory,'frame.png');
      const object=await getMedia(source.storage_key,undefined,AbortSignal.timeout(30_000));
      requireCondition(object.Body,409,'ASSET_UNAVAILABLE','源视频内容不可读取。');
      let bytes=0; const digest=createHash('sha256');
      const limiter=new Transform({transform(chunk:Buffer,_encoding,callback){bytes+=chunk.length;if(bytes>expected)return callback(new AppError(413,'FILE_TOO_LARGE','视频大小与核验记录不一致。'));digest.update(chunk);callback(null,chunk);}});
      await pipeline(Readable.from(object.Body as AsyncIterable<Uint8Array>),limiter,createWriteStream(path,{flags:'wx'}),{signal:AbortSignal.timeout(30_000)});
      requireCondition(bytes===expected&&digest.digest('hex')===source.content_hash,409,'ASSET_UNAVAILABLE','源视频内容与核验记录不一致。');
      const frame=await extractVideoFrame(path,output,clip,Number(source.metadata.duration),data.edge);
      const size=(await stat(output)).size;
      requireCondition(size>0&&size<=mediaLimits().maxBytes,413,'FILE_TOO_LARGE','抽取图片超过素材大小限制。');
      const metadata={...await probeMedia(output,'image',size),extraction:{sourceAssetId:source.id,sourceContentHash:source.content_hash,nodeId:data.nodeId,clipId:data.clipId,
        projectRevision:data.baseRevision,edge:data.edge,...frame}};
      resultId=randomUUID();const key=`${projectId}/${resultId}/${randomUUID()}`;
      storedKey=key;await putMedia(key,output,size);
      // Never publish a frame from a clip that changed during decoding.
      const current=await client.query('SELECT revision FROM projects WHERE id=$1 AND owner_id=$2 FOR UPDATE',[projectId,actor.id]);
      requireCondition(current.rows[0]?.revision===data.baseRevision,409,'REVISION_CONFLICT','抽帧期间项目已更新，请重新打开片段菜单后重试。');
      const valid=await client.query("SELECT id FROM assets WHERE id=$1 AND project_id=$2 AND status='ready' AND archived_at IS NULL FOR SHARE",[source.id,projectId]);
      requireCondition(valid.rowCount,409,'ASSET_UNAVAILABLE','源视频已不可用。');
      const name=`${String(clip.name||source.name).replace(/[\x00-\x1f\x7f/\\]/g,'_').slice(0,235)}-${data.edge==='first'?'首帧':'尾帧'}.png`;
      const contentHash=createHash('sha256').update(await readFile(output)).digest('hex');
      const {rows:[asset]}=await client.query<AssetRow>(`INSERT INTO assets(id,project_id,name,type,status,storage_key,expected_bytes,declared_mime,request_hash,content_hash,metadata)
        VALUES($1,$2,$3,'image','ready',$4,$5,'image/png',$6,$7,$8) RETURNING *`,[resultId,projectId,name,key,size,hash,contentHash,metadata]);
      const response={asset:assetView(asset)};
      await client.query('INSERT INTO asset_commands(project_id,command_id,asset_id,actor_id,request_hash,response) VALUES($1,$2,$3,$4,$5,$6)',[projectId,data.commandId,resultId,actor.id,hash,response]);
      return response;
    });
  } catch(error) {
    // A lost COMMIT response must not delete an object already accepted by PostgreSQL.
    if(storedKey&&resultId){const accepted=await database().query('SELECT id FROM assets WHERE id=$1 AND storage_key=$2',[resultId,storedKey]);if(!accepted.rowCount)await deleteMedia(storedKey).catch(()=>{});}
    if(error instanceof AppError)throw error;
    throw new AppError(503,'FRAME_EXTRACTION_FAILED','图片抽取失败，请稍后重试。');
  } finally {active--;if(directory)await rm(directory,{recursive:true,force:true});}
}
