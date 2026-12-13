import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';import {tmpdir} from 'node:os';
import sharp from 'sharp';
import type {McpActor} from './auth';
import {readAsset} from '../assets';
import {getMedia} from '../storage';
import {requireCondition} from '../errors';

const run=promisify(execFile),MAX=4*1024*1024,requireModule=createRequire(import.meta.url);
const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
async function sourceBytes(key:string){const response=await getMedia(key,undefined,AbortSignal.timeout(30_000));requireCondition(response.Body,409,'ASSET_UNAVAILABLE','素材内容不可读取。');const bytes=await response.Body.transformToByteArray();requireCondition(bytes.length<=110*1024*1024,413,'RESULT_TOO_LARGE','素材超过查看处理限制。');return bytes;}
export async function inspectAsset(actor:McpActor,input:any){
  const asset=await readAsset(actor,input.projectId,input.assetId);requireCondition(asset.status==='ready',409,'ASSET_UNAVAILABLE','素材尚未就绪。');const source=await sourceBytes(asset.storage_key),items:any[]=[],media:Array<{type:'image'|'audio';data:string;mimeType:string}>=[];
  const add=(kind:string,bytes:Uint8Array,mimeType:string,extra:Record<string,unknown>={})=>{requireCondition(media.reduce((n,m)=>n+Buffer.byteLength(m.data,'base64'),0)+bytes.length<=MAX,413,'RESULT_TOO_LARGE','派生媒体超过 4 MiB，请减少帧数或尺寸。');const contentIndex=media.length+1;items.push({kind,mime:mimeType,contentHash:hash(bytes),contentIndex,...extra});media.push({type:mimeType.startsWith('audio/')?'audio':'image',data:Buffer.from(bytes).toString('base64'),mimeType});};
  if(input.kind==='image'){requireCondition(asset.type==='image',400,'UNSUPPORTED_MEDIA','此素材不是图片。');const bytes=await sharp(source).resize({width:input.maxDimension??1024,height:input.maxDimension??1024,fit:'inside',withoutEnlargement:true}).webp({quality:85}).toBuffer();add('image',bytes,'image/webp');}
  else {const ffmpegPath=process.env.FFMPEG_PATH||requireModule('ffmpeg-static') as string;requireCondition(ffmpegPath,503,'TEMPORARY_UNAVAILABLE','媒体查看组件不可用。');const dir=await mkdtemp(join(tmpdir(),'ii-mcp-inspect-'));try{const ext=asset.type==='video'?'.mp4':'.audio',sourcePath=join(dir,`source${ext}`);await writeFile(sourcePath,source);if(input.kind==='video_frames'){requireCondition(asset.type==='video',400,'UNSUPPORTED_MEDIA','此素材不是视频。');const unique=[...new Set(input.times)] as number[];requireCondition(unique.length===input.times.length,400,'INVALID_ARGUMENT','抽帧时间不能重复。');for(const [index,time]of unique.entries()){requireCondition(time<=Number(asset.metadata.duration),400,'INVALID_TIME','抽帧时间超过素材时长。');const output=join(dir,`frame-${index}.jpg`);await run(ffmpegPath,['-hide_banner','-loglevel','error','-ss',String(time),'-i',sourcePath,'-frames:v','1','-vf',`scale='min(${input.maxDimension??1024},iw)':-2`,'-q:v','3','-y',output],{timeout:20_000,maxBuffer:1024*1024});add('video_frame',await readFile(output),'image/jpeg',{sourceTime:time});}}else{requireCondition(asset.type==='audio'||asset.type==='video'&&asset.metadata.hasAudio,400,'UNSUPPORTED_MEDIA','素材没有音轨。');requireCondition(input.startTime+input.duration<=Number(asset.metadata.duration)+0.05,400,'INVALID_TIME','音频片段超过素材时长。');const output=join(dir,'excerpt.mp3');await run(ffmpegPath,['-hide_banner','-loglevel','error','-ss',String(input.startTime),'-t',String(input.duration),'-i',sourcePath,'-vn','-codec:a','libmp3lame','-b:a','128k','-y',output],{timeout:20_000,maxBuffer:1024*1024});add('audio_excerpt',await readFile(output),'audio/mpeg',{sourceTime:input.startTime,duration:input.duration});}}finally{await rm(dir,{recursive:true,force:true});}}
  return{data:{assetId:asset.id,sourceContentHash:asset.content_hash,items,limitations:['派生内容来自原素材，不包含时间线合成效果，也不代表内容质量验收。']},media};
}
