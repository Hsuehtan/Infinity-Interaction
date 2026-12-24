import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {asset,read,state,save,fail,hash} from './files.mjs';
import {assetUses} from '../core/references.mjs';
export {referenceIssues,assetUses} from '../core/references.mjs';

const decode = promisify(execFile);
const tool = fileURLToPath(new URL('../bin/ii-frame',import.meta.url));
const active = new Set();
export function guardReferences(old,next) {
  const after=new Map(next.assets.map(a=>[a.id,a]));
  const uses=assetUses(next);
  for(const a of old.assets){
    if(after.has(a.id))continue;
    if(uses.has(a.id))fail('「'+(a.name||a.id)+'」仍被使用：'+uses.get(a.id).map(u=>u.label).join('、'));
  }
}
export function unregisterAsset(root,digest,id){
  const {project,digest:current}=read(root);
  if(current!==digest)fail('工程已更新，请重新核对',409);
  if(!project.assets.some(a=>a.id===id))fail('找不到素材');
  const next={...project,assets:project.assets.filter(a=>a.id!==id)};
  guardReferences(project,next);
  // A history entry or external editor can still rely on this file. Never unlink.
  return save(root,digest,next);
}

export async function extractFrame(root,{digest,nodeId,clipId,edge,sourceDigest}={}) {
  if(active.has(root)||active.size>=2)fail('正在抽帧，请稍候再试',409);
  const {project,digest:current}=read(root);
  if(current!==digest)fail('工程已更新，请重新核对片段',409);
  if(!['first','last'].includes(edge))fail('请选择首帧或尾帧');
  const node=project.graph.nodes.find(n=>n.id===nodeId);
  const clip=node?.data.timeline?.tracks.flatMap(t=>t.clips).find(c=>c.id===clipId);
  if(!clip||clip.type!=='video')fail('请选择本工程的视频片段');
  const source=project.assets.find(a=>a.id===clip.assetId&&a.type==='video');
  if(!source)fail('视频素材未登记');
  const info=asset(root,source);
  if(sourceDigest!==undefined&&sourceDigest!==info.digest)fail('原视频已变更，请重新选择',409);
  if(info.type!=='video/mp4')fail('本机抽帧支持 MP4 视频，请使用 H.264 MP4');
  const frozen=clip.freezeFrameTime!==undefined;
  const start=clip.freezeFrameTime??clip.sourceStart??0;
  const span=clip.duration*(clip.playbackRate??1);
  const end=frozen?start:start+Math.min(span,clip.sourceSpan??span);
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||(!frozen&&end<=start)||
     info.duration&&(start>=info.duration||end>info.duration+.001))fail('请检查视频裁剪范围');
  const exclusive=edge==='last'&&!frozen;
  active.add(root);
  try {
    let png,meta;
    try{
      const result=await decode(tool,[info.p,String(exclusive?end:start),exclusive?'before':'at'],
        {encoding:'buffer',timeout:45_000,killSignal:'SIGKILL',maxBuffer:64*1024*1024});
      png=result.stdout;
      meta=JSON.parse(result.stderr.toString().trim().split('\n').at(-1));
      if(!png.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))||
         png.readUInt32BE(16)!==meta.width||png.readUInt32BE(20)!==meta.height)throw Error();
    }catch(e){
      if(e.code==='ENOENT')fail('未安装本机抽帧组件，请重新安装本地版',503);
      fail(e.killed?'抽帧超时，请缩短源视频后再试':'无法解码此视频，请确认是可播放的本地 MP4 并重试');
    }
    if(read(root).digest!==digest||asset(root,source).digest!==info.digest)fail('抽帧期间工程或原视频已更新，请重试',409);
    const frameSource={assetId:source.id,digest:info.digest,nodeId,clipId,edge,start,end,
      sourceTime:meta.sourceTime,frameIndex:meta.frameIndex};
    const sha256=hash(png);
    const known=project.assets.find(a=>{
      const s=a.metadata?.frameSource;
      return s&&Object.entries(frameSource).every(([k,v])=>s[k]===v)&&asset(root,a).digest===sha256;
    });
    if(known)return {...state(root),frameId:known.id};
    const id=randomUUID(),relativePath='assets/'+id+'.png',file=path.join(root,relativePath);
    if(fs.realpathSync(path.dirname(file))!==path.join(root,'assets'))fail('素材目录无效');
    const image={id,type:'image',name:(clip.name||clip.id)+'-'+(edge==='first'?'首帧':'尾帧')+'.png',
      relativePath,importedAt:new Date().toISOString(),metadata:{width:meta.width,height:meta.height,frameSource,sha256}};
    const fd=fs.openSync(file,'wx',0o600);
    try {
      try{fs.writeFileSync(fd,png);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
      if(asset(root,image).digest!==sha256)fail('图片写入不完整，请重试');
      project.assets.push(image);
      return {...save(root,digest,project),frameId:id};
    } catch(e) {
      // A save can fail during post-commit verification. Never delete a committed image.
      try{if(!read(root).project.assets.some(a=>a.relativePath===relativePath))fs.unlinkSync(file)}catch{}
      throw e;
    }
  }finally{active.delete(root)}
}
