import {packageClosure} from '../interaction-packages';
import {copyActivityRecords} from '../copy-scene';
import {activityAssets,activityRoutes,activitySchema} from '../../shared/activity';
import {emptyAchievements,achievementReferences} from '../../shared/achievements';
import {validateAchievements} from '../achievements';
import {AppError} from '../errors';
import {randomUUID} from 'node:crypto';
import {interactionReviewFingerprint} from './interaction-review';
import type {PoolClient} from 'pg';
import type {ProjectDocument,Operation} from '../../app/infinite/model';
import type {AppNode,NodeTimeline,TimelineClip,TimelineMediaClip,TimelineTrack} from '../../app/_types';
import {ensureNodeTimeline} from '../../app/_features/node-timeline/schema';
import {getTimelineClipOutputHandleId,NODE_DEFAULT_OUTPUT_ID} from '../../app/_utils/timelineOutputEdges';
import {requireCondition} from '../errors';
import {editOperationSchema} from '../../shared/mcp-contracts';

type ExternalOperation=ReturnType<typeof editOperationSchema.parse>;
type Asset={id:string;type:'image'|'video'|'audio';name:string;metadata:Record<string,unknown>;status:string;archived_at:Date|null};
const clone=<T>(value:T):T=>structuredClone(value);
const isNew=(id:string)=>id.startsWith('new:');

function node(doc:ProjectDocument,id:string){const value=doc.graph.nodes.find(item=>item.id===id);requireCondition(value,409,'TARGET_MISSING','目标场景已删除。');return value;}
function timeline(doc:ProjectDocument,sceneId:string){const target=node(doc,sceneId);target.data.timeline=ensureNodeTimeline(target.data.timeline);return target.data.timeline;}
function clipRef(value:NodeTimeline,id:string){for(const track of value.tracks){const clip=track.clips.find(item=>item.id===id);if(clip)return{track,clip};}throw Object.assign(new Error('目标片段已删除。'),{status:409,code:'TARGET_MISSING'});}
function roleMatches(track:TimelineTrack,role:string){return ['interaction','achievement'].includes(role)?track.type===role:track.type==='media'&&(track.mediaRole??'main')===role;}
function resolveTrack(value:NodeTimeline,role:string,requested?:string){
  if(requested){const track=value.tracks.find(item=>item.id===requested);requireCondition(track&&roleMatches(track,role),409,'AMBIGUOUS_TRACK','指定轨道不存在或角色不兼容。');requireCondition(!track.locked,409,'TRACK_LOCKED','轨道已锁定。');return track;}
  const candidates=value.tracks.filter(item=>roleMatches(item,role)&&!item.locked);
  requireCondition(candidates.length<=1,409,'AMBIGUOUS_TRACK','存在多个兼容轨道，请明确指定 trackId。');
  if(candidates[0])return candidates[0];
  const created:TimelineTrack={id:randomUUID(),type:role==='achievement'?'achievement':role==='interaction'?'interaction':'media',...(['interaction','achievement'].includes(role)?{}:{mediaRole:role as 'main'|'overlay'|'audio'}),name:role==='interaction'?'互动':role==='main'?'主画面':role==='audio'?'音频':'叠画',clips:[]};
  value.tracks.push(created);return created;
}
function markReviews(value:NodeTimeline,mediaClipId:string){for(const track of value.tracks)for(const clip of track.clips)if(clip.type==='button'&&clip.relatedMediaClipId===mediaClipId)clip.reviewRequired='position';}
function setEdge(doc:ProjectDocument,source:string,handle:string,target:string|null){doc.graph.edges=doc.graph.edges.filter(edge=>!(edge.source===source&&edge.sourceHandle===handle));if(target){requireCondition(source!==target,400,'INVALID_EXIT','出口不能连接自身。');node(doc,target);doc.graph.edges.push({id:randomUUID(),source,sourceHandle:handle,target});}}

export async function compileEdit(client:PoolClient,projectId:string,source:ProjectDocument,raw:unknown[],existingIdMap:Record<string,string>={}){
  const operations=raw.map(item=>editOperationSchema.parse(item));
  const working=clone(source),idMap=existingIdMap;
  const rid=(id:string)=>{if(!isNew(id))return id;return idMap[id]??(idMap[id]=randomUUID());};
  const {rows:assetRows}=await client.query<Asset>('SELECT id,type,name,metadata,status,archived_at FROM assets WHERE project_id=$1',[projectId]);
  const assets=new Map(assetRows.map(asset=>[asset.id,asset]));
  const requireAsset=(id:string)=>{const asset=assets.get(id);requireCondition(asset?.status==='ready'&&!asset.archived_at,409,'ASSET_UNAVAILABLE','素材不属于项目或尚不可用。');return asset;};
  const changeIds=new Set<string>();
  for(const op of operations as any[]){
    switch(op.type){
      case 'achievement.upsert':case 'achievement-component.upsert':{
        const system=working.achievements??emptyAchievements();working.achievements=system;
        if(op.type==='achievement.upsert'){const definition={...op.definition,id:rid(op.definition.id)};system.definitions=[...system.definitions.filter(d=>d.id!==definition.id),definition];}
        else{const component=clone(op.component);component.id=rid(component.id);for(const layer of component.layers){layer.id=rid(layer.id);if(layer.type==='progress')layer.achievementId=rid(layer.achievementId);if(layer.type==='text')for(const token of layer.tokens)if(token.type==='binding')token.achievementId=rid(token.achievementId);}system.components=[...system.components.filter(c=>c.id!==component.id),component];}
        break;
      }
      case 'achievement.remove':case 'achievement-component.remove':{
        const system=working.achievements??emptyAchievements(),id=rid(op.id),kind=op.type==='achievement.remove'?'definition':'component';
        const uses=achievementReferences(system,working.graph,kind,id);
        if(uses.length)throw new AppError(409,'ACHIEVEMENT_IN_USE',`仍被引用：${uses.map(use=>use.label).join('、')}`,{uses});
        working.achievements={...system,definitions:kind==='definition'?system.definitions.filter(d=>d.id!==id):system.definitions,components:kind==='component'?system.components.filter(c=>c.id!==id):system.components};break;
      }
      case 'achievement-clip.insert':{
        const tl=timeline(working,rid(op.sceneId)),track=resolveTrack(tl,'achievement',op.trackId&&rid(op.trackId));
        const id=rid(op.clipId);requireCondition(!tl.tracks.some(t=>t.clips.some(c=>c.id===id)),409,'DUPLICATE_ID','片段身份重复。');
        track.clips.push({id,type:'achievement',componentId:rid(op.componentId),startTime:op.startTime,duration:op.duration,rect:op.rect,rotation:op.rotation??0,opacity:op.opacity??1,enabled:op.enabled??true,hidden:op.hidden??false});tl.duration=Math.max(tl.duration,op.startTime+op.duration);break;
      }
      case 'achievement-clip.update':case 'achievement-clip.remove':{
        const tl=timeline(working,rid(op.sceneId)),{track,clip}=clipRef(tl,rid(op.clipId));requireCondition(!track.locked,409,'TRACK_LOCKED','轨道已锁定。');requireCondition(clip.type==='achievement',400,'UNSUPPORTED_EDIT','需要成就组件片段。');
        if(op.type==='achievement-clip.remove')track.clips=track.clips.filter(c=>c.id!==clip.id);else{Object.assign(clip,op.patch);tl.duration=Math.max(tl.duration,clip.startTime+clip.duration);}break;
      }
      case'project.update':if(op.title!==undefined)working.title=op.title;if(op.ratio!==undefined)working.settings.ratio=op.ratio;if(op.language!==undefined)working.settings.language=op.language;break;
      case'scene.create':{const id=rid(op.sceneId);requireCondition(!working.graph.nodes.some(n=>n.id===id),400,'DUPLICATE_ID','场景身份重复。');working.graph.nodes.push({id,type:op.kind,position:op.position,data:{type:op.kind,title:op.title,bodyText:op.bodyText??'',timeline:{version:2,duration:0,tracks:[],bookmarks:[]}}} as AppNode);changeIds.add(id);break;}
      case'scene.update':{const n=node(working,rid(op.sceneId));if(op.patch.title!==undefined)n.data.title=op.patch.title;if(op.patch.bodyText!==undefined)n.data.bodyText=op.patch.bodyText;if(op.patch.kind!==undefined){n.type=op.patch.kind;n.data.type=op.patch.kind;}changeIds.add(n.id);break;}
      case'scene.edit_text':{const n=node(working,rid(op.sceneId)),chars=Array.from(n.data.bodyText??'');requireCondition(op.offset+op.deleteCount<=chars.length,400,'INVALID_ARGUMENT','原文替换范围越界。');chars.splice(op.offset,op.deleteCount,...Array.from(String(op.text)));requireCondition(chars.length<=100000,400,'INVALID_ARGUMENT','场景原文超过长度限制。');n.data.bodyText=chars.join('');changeIds.add(n.id);break;}
      case'scene.copy':{const original=clone(node(working,rid(op.sourceSceneId))),id=rid(op.sceneId);original.id=id;original.position=op.position;original.type=op.kind??'scene';original.data.type=original.type;original.data.title=op.title;const local=new Map<string,string>();const tl=ensureNodeTimeline(original.data.timeline);for(const track of tl.tracks){const old=track.id;track.id=randomUUID();local.set(old,track.id);for(const clip of track.clips){const before=clip.id;clip.id=randomUUID();local.set(before,clip.id);if(clip.type==='button'&&clip.choiceGroupId){const group=local.get(clip.choiceGroupId)??randomUUID();local.set(clip.choiceGroupId,group);clip.choiceGroupId=group;}}}for(const [key,value]of local)idMap[`${op.sceneId}:${key}`]=value;copyActivityRecords(tl);original.data.timeline=tl;working.graph.nodes.push(original);changeIds.add(id);break;}
      case'scene.move':node(working,rid(op.sceneId)).position=op.position;changeIds.add(rid(op.sceneId));break;
      case'scene.set_duration':{const tl=timeline(working,rid(op.sceneId));const end=Math.max(0,...tl.tracks.flatMap(t=>t.clips.map(c=>c.startTime+c.duration)));requireCondition(op.duration>=end,400,'INVALID_TIME','场景时长不能短于片段终点。');tl.duration=op.duration;changeIds.add(rid(op.sceneId));break;}
      case'scene.remove':{const id=rid(op.sceneId);node(working,id);working.graph.nodes=working.graph.nodes.filter(n=>n.id!==id);working.graph.edges=working.graph.edges.filter(e=>e.source!==id&&e.target!==id);break;}
      case'exit.set':{const sourceId=rid(op.sourceSceneId);const n=node(working,sourceId);requireCondition(n.type!=='end'||op.exit.kind!=='default',400,'INVALID_EXIT','结局场景没有默认出口。');let handle=NODE_DEFAULT_OUTPUT_ID;if(op.exit.kind!=='default'){let interactionId=rid(op.exit.interactionId);if(op.exit.kind==='success'&&op.exit.optionId)interactionId=rid(op.exit.optionId);handle=getTimelineClipOutputHandleId(interactionId,op.exit.kind==='timeout'?'timeout':'click');}setEdge(working,sourceId,handle,op.targetSceneId?rid(op.targetSceneId):null);break;}
      case'track.create':{const tl=timeline(working,rid(op.sceneId)),id=rid(op.trackId);requireCondition(!tl.tracks.some(t=>t.id===id),400,'DUPLICATE_ID','轨道身份重复。');const track:TimelineTrack={id,type:op.role==='achievement'?'achievement':op.role==='interaction'?'interaction':'media',...(['interaction','achievement'].includes(op.role)?{}:{mediaRole:op.role}),name:op.name,clips:[]};const at=op.afterTrackId?tl.tracks.findIndex(t=>t.id===rid(op.afterTrackId))+1:tl.tracks.length;tl.tracks.splice(Math.max(0,at),0,track);changeIds.add(rid(op.sceneId));break;}
      case'track.update':{const tl=timeline(working,rid(op.sceneId)),track=tl.tracks.find(t=>t.id===rid(op.trackId));requireCondition(track,409,'TARGET_MISSING','轨道已删除。');requireCondition(!track.locked,409,'TRACK_LOCKED','轨道已锁定。');Object.assign(track,op.patch);changeIds.add(rid(op.sceneId));break;}
      case'track.reorder':{const tl=timeline(working,rid(op.sceneId)),index=tl.tracks.findIndex(t=>t.id===rid(op.trackId));requireCondition(index>=0&&op.targetIndex<tl.tracks.length,400,'INVALID_ARGUMENT','轨道位置无效。');const [track]=tl.tracks.splice(index,1);tl.tracks.splice(op.targetIndex,0,track);changeIds.add(rid(op.sceneId));break;}
      case'track.remove':{const tl=timeline(working,rid(op.sceneId)),track=tl.tracks.find(t=>t.id===rid(op.trackId));requireCondition(track&&!track.locked&&track.clips.length===0,409,track?.locked?'TRACK_LOCKED':'UNSUPPORTED_EDIT','只能删除未锁定的空轨道。');tl.tracks=tl.tracks.filter(t=>t!==track);changeIds.add(rid(op.sceneId));break;}
      case'media.insert':{const tl=timeline(working,rid(op.sceneId)),asset=requireAsset(op.assetId),id=rid(op.clipId);const expected=op.role==='audio'?'audio':asset.type;requireCondition(asset.type===expected||(op.role==='audio'&&asset.type==='video'&&asset.metadata.hasAudio),409,'ASSET_TYPE_MISMATCH','素材类型与轨道不兼容。');if(asset.type!=='image'){const max=Number(asset.metadata.duration);requireCondition(Number.isFinite(max)&&op.sourceStart!==(undefined)&&op.sourceStart+op.duration<=max+0.05||Number.isFinite(max)&&(op.sourceStart??0)+op.duration<=max+0.05,400,'INVALID_TIME','素材裁剪范围越界。');}const track=resolveTrack(tl,op.role,op.trackId&&rid(op.trackId));const clip:TimelineMediaClip={id,type:op.role==='audio'?'audio':asset.type,assetId:asset.id,src:`/api/projects/${projectId}/assets/${asset.id}/content`,name:asset.name,startTime:op.startTime,duration:op.duration,sourceStart:op.sourceStart??0,sourceDuration:asset.type==='image'?undefined:Number(asset.metadata.duration),enabled:true,hidden:false,opacity:1,rotation:0,playbackRate:asset.type==='image'?undefined:1,volume:asset.type==='image'?undefined:1,muted:false,...(op.rect?{rect:op.rect}:{})};track.clips.push(clip);tl.duration=Math.max(tl.duration,clip.startTime+clip.duration);changeIds.add(rid(op.sceneId));break;}
      case'media.update':{const tl=timeline(working,rid(op.sceneId)),{track,clip}=clipRef(tl,rid(op.clipId));requireCondition(!track.locked&&clip.type!=='button'&&clip.type!=='achievement',409,track.locked?'TRACK_LOCKED':'UNSUPPORTED_EDIT','片段不可编辑。');Object.assign(clip,op.patch);markReviews(tl,clip.id);tl.duration=Math.max(tl.duration,clip.startTime+clip.duration);changeIds.add(rid(op.sceneId));break;}
      case'media.move':{const tl=timeline(working,rid(op.sceneId)),ref=clipRef(tl,rid(op.clipId));requireCondition(!ref.track.locked&&ref.clip.type!=='button'&&ref.clip.type!=='achievement',409,'UNSUPPORTED_EDIT','片段不可移动。');ref.track.clips=ref.track.clips.filter(c=>c!==ref.clip);ref.clip.startTime=op.startTime;resolveTrack(tl,ref.track.mediaRole??(ref.clip.type==='audio'?'audio':'main'),op.trackId&&rid(op.trackId)).clips.push(ref.clip);markReviews(tl,ref.clip.id);tl.duration=Math.max(tl.duration,ref.clip.startTime+ref.clip.duration);changeIds.add(rid(op.sceneId));break;}
      case'media.trim':{const tl=timeline(working,rid(op.sceneId)),{track,clip}=clipRef(tl,rid(op.clipId));requireCondition(!track.locked&&clip.type!=='button'&&clip.type!=='achievement'&&(clip.type!=='image'||op.sourceStart===0),409,'UNSUPPORTED_EDIT','片段不可裁剪。');clip.sourceStart=op.sourceStart;clip.duration=op.duration;markReviews(tl,clip.id);changeIds.add(rid(op.sceneId));break;}
      case'media.split':{const tl=timeline(working,rid(op.sceneId)),{track,clip}=clipRef(tl,rid(op.clipId));requireCondition(!track.locked&&clip.type!=='button'&&clip.type!=='achievement'&&op.atTime>clip.startTime&&op.atTime<clip.startTime+clip.duration,400,'INVALID_TIME','分割点必须位于片段内部。');const left=op.atTime-clip.startTime,right=clone(clip) as TimelineMediaClip;right.id=rid(op.rightClipId);right.startTime=op.atTime;right.duration=clip.duration-left;right.sourceStart=(clip.sourceStart??0)+left*(clip.playbackRate??1);clip.duration=left;track.clips.push(right);markReviews(tl,clip.id);changeIds.add(rid(op.sceneId));break;}
      case'media.duplicate':{const tl=timeline(working,rid(op.sceneId)),ref=clipRef(tl,rid(op.clipId));requireCondition(ref.clip.type!=='button'&&ref.clip.type!=='achievement',400,'UNSUPPORTED_EDIT','互动不能作为媒体复制。');const copy=clone(ref.clip) as TimelineMediaClip;copy.id=rid(op.newClipId);copy.startTime=op.startTime;delete copy.linkGroupId;resolveTrack(tl,ref.track.mediaRole??(copy.type==='audio'?'audio':'main'),op.trackId&&rid(op.trackId)).clips.push(copy);tl.duration=Math.max(tl.duration,copy.startTime+copy.duration);changeIds.add(rid(op.sceneId));break;}
      case'media.replace':{const tl=timeline(working,rid(op.sceneId)),{track,clip}=clipRef(tl,rid(op.clipId)),asset=requireAsset(op.assetId);requireCondition(!track.locked&&clip.type!=='button'&&clip.type!=='achievement'&&clip.type===asset.type,409,'ASSET_TYPE_MISMATCH','替换素材类型不一致。');const available=asset.type==='image'?clip.duration:Number(asset.metadata.duration)/(clip.playbackRate??1);requireCondition(op.shorterPolicy==='shorten'||available+0.05>=clip.duration,409,'RESULT_TOO_SHORT','替换素材短于片段。');clip.assetId=asset.id;clip.src=`/api/projects/${projectId}/assets/${asset.id}/content`;clip.sourceStart=0;if(available<clip.duration)clip.duration=available;markReviews(tl,clip.id);changeIds.add(rid(op.sceneId));break;}
      case'media.remove':{const tl=timeline(working,rid(op.sceneId)),ref=clipRef(tl,rid(op.clipId));requireCondition(ref.clip.type!=='button'&&ref.clip.type!=='achievement',400,'UNSUPPORTED_EDIT','请使用互动删除操作。');ref.track.clips=ref.track.clips.filter(c=>c!==ref.clip);markReviews(tl,ref.clip.id);changeIds.add(rid(op.sceneId));break;}
      case'audio.separate':{const tl=timeline(working,rid(op.sceneId)),ref=clipRef(tl,rid(op.videoClipId));requireCondition(ref.clip.type==='video'&&ref.clip.sourceAudioEnabled!==false,409,'UNSUPPORTED_EDIT','视频原声无法分离或已分离。');const asset=requireAsset(ref.clip.assetId!);requireCondition(asset.metadata.hasAudio,409,'UNSUPPORTED_EDIT','视频没有可分离原声。');const link=randomUUID();ref.clip.sourceAudioEnabled=false;ref.clip.linkGroupId=link;const audio={...clone(ref.clip),id:rid(op.audioClipId),type:'audio' as const,sourceVideoClipId:ref.clip.id,linkGroupId:link};resolveTrack(tl,'audio').clips.push(audio);changeIds.add(rid(op.sceneId));break;}
      case'audio.restore':{const tl=timeline(working,rid(op.sceneId)),ref=clipRef(tl,rid(op.videoClipId));requireCondition(ref.clip.type==='video'&&ref.clip.sourceAudioEnabled===false,409,'UNSUPPORTED_EDIT','视频原声未分离。');for(const track of tl.tracks)track.clips=track.clips.filter(c=>!(c.type==='audio'&&c.sourceVideoClipId===ref.clip.id));ref.clip.sourceAudioEnabled=true;delete ref.clip.linkGroupId;changeIds.add(rid(op.sceneId));break;}
      case'generated_video.insert':case'generated_video.replace':{const {rows:[job]}=await client.query('SELECT result_asset_id,status FROM generation_jobs WHERE id=$1 AND project_id=$2',[op.jobId,projectId]);requireCondition(job?.status==='succeeded'&&job.result_asset_id,409,'ASSET_UNAVAILABLE','生成结果尚未可用。');const translated=op.type==='generated_video.insert'?{type:'media.insert',sceneId:op.sceneId,clipId:op.clipId,assetId:job.result_asset_id,startTime:op.startTime,duration:Number(requireAsset(job.result_asset_id).metadata.duration),role:'main'}:{type:'media.replace',sceneId:op.sceneId,clipId:op.clipId,assetId:job.result_asset_id,shorterPolicy:op.shorterPolicy};const nested=await compileEdit(client,projectId,working,[translated],idMap);Object.assign(working,nested.preview);changeIds.add(rid(op.sceneId));break;}
      case 'checkpoints.set':{
        working.checkpoints={...op.policy,scenes:op.policy.scenes?.map((s:{nodeId:string})=>({...s,nodeId:rid(s.nodeId)})),clips:op.policy.clips?.map((s:{nodeId:string;clipId:string})=>({...s,nodeId:rid(s.nodeId),clipId:rid(s.clipId)}))};
        break;
      }
      case 'component.patch':
      case 'activity.target.patch':
      case 'activity.upsert':{
        const sceneId=rid(op.sceneId),tl=timeline(working,sceneId),id=rid(op.interactionId);
        const owner=tl.tracks.find(t=>t.clips.some(c=>c.id===id));
        const prior=owner?.clips.find(c=>c.id===id);
        requireCondition(!owner?.locked,409,'TRACK_LOCKED','互动所在轨道已锁定。');
        requireCondition(!prior||prior.type==='button'&&prior.activity,409,'INTERACTION_CONFLICT','不能覆盖其他类型片段。');
        if(op.type==='component.patch'){
          requireCondition(prior?.type==='button'&&prior.activity?.version===2&&prior.activity.kind==='component',409,'TARGET_MISSING','组件不存在。');
          const a=prior.activity;
          Object.assign(a.params,op.params);
          for(const [k,ref] of Object.entries(op.resources??{}))if(ref)a.resources[k]=ref as {assetId:string};else delete a.resources[k];
          prior.activity=activitySchema.parse(a);
          if(op.rect)prior.rect=op.rect;
        }else if(op.type==='activity.target.patch'){
          requireCondition(prior?.type==='button'&&prior.activity?.version===1,409,'TARGET_MISSING','停帧片段不存在。');
          const field=prior.activity.targets.find(t=>t.id===op.targetId);
          requireCondition(field,409,'TARGET_MISSING','互动目标不存在。');
          for(const k of ['name','feedback','rect'])if(op[k]!==undefined)Object.assign(field,{[k]:op[k]});
          prior.activity=activitySchema.parse(prior.activity);
        }else{
          const activity=activitySchema.parse(op.activity);
          for(const effect of activity.effects??[])effect.achievementId=rid(effect.achievementId);
          for(const asset of activityAssets(activity))requireCondition(requireAsset(asset.id).type===asset.type,409,'ASSET_TYPE_MISMATCH','目标素材类型不匹配。');
          const track=owner??resolveTrack(tl,'interaction',op.trackId);
          const next={enabled:true,rect:{x:0,y:0,width:1,height:1},...prior,id,type:'button' as const,pauseOnShow:activity.version===1||activity.mode==="paused",activity,name:op.label,label:op.label,startTime:op.startTime,duration:op.duration};
          if(op.rect)next.rect=op.rect;
          if(op.timeoutEffects){
            requireCondition(activity.version===2&&activity.kind==='native',400,'INVALID_ACTIVITY','超时效果仅用于原生计时片段');
            Object.assign(next,{achievementActions:{success:[],timeout:op.timeoutEffects.map((e:{achievementId:string;formula:string})=>({...e,achievementId:rid(e.achievementId)}))}});
          }
          tl.duration=Math.max(tl.duration,op.startTime+op.duration);
          if(op.relatedMediaClipId!==undefined)Object.assign(next,{relatedMediaClipId:op.relatedMediaClipId?rid(op.relatedMediaClipId):undefined});
          track.clips=track.clips.filter(c=>c.id!==id);track.clips.push(next);
          const prefix='activity:'+id+':';
          const valid=new Set(activityRoutes(activity).filter(r=>!r.resume).map(r=>prefix+r.id));
          working.graph.edges=working.graph.edges.filter(e=>e.source!==sceneId||!e.sourceHandle?.startsWith(prefix)||valid.has(e.sourceHandle));
          for(const link of op.connections??[]){
            requireCondition(valid.delete(prefix+link.exitId),400,'INVALID_EXIT','出口重复、不存在或为续播。');
            setEdge(working,sceneId,prefix+link.exitId,link.targetSceneId?rid(link.targetSceneId):null);
          }
        }
        changeIds.add(sceneId);break;
      }
      case'interaction.upsert':{const sceneId=rid(op.sceneId),tl=timeline(working,sceneId),interactionId=rid(op.interactionId),relatedMediaClipId=op.relatedMediaClipId==null?undefined:rid(op.relatedMediaClipId);requireCondition(op.startTime+op.duration<=tl.duration||tl.duration===0,400,'INVALID_TIME','互动窗口超过场景时长。');const existing=tl.tracks.flatMap(t=>t.clips).filter(c=>c.type==='button'&&(c.id===interactionId||c.choiceGroupId===interactionId));if(existing.length)requireCondition(existing.every(c=>c.type==='button'&&c.template===op.template),409,'INTERACTION_CONFLICT','互动模板不能更换。');requireCondition(existing.every(c=>(c.keyframes??[]).every(keyframe=>keyframe.time<=op.duration)),409,'UNSUPPORTED_EDIT','缩短互动会改变已有关键帧，请先在时间线调整关键帧。');const originalTrack=tl.tracks.find(track=>track.clips.some(c=>existing.includes(c)));requireCondition(tl.tracks.filter(track=>track.clips.some(c=>existing.includes(c))).every(track=>!track.locked),409,'TRACK_LOCKED','互动所在轨道已锁定。');for(const track of tl.tracks)track.clips=track.clips.filter(c=>!(c.type==='button'&&(c.id===interactionId||c.choiceGroupId===interactionId)));const track=originalTrack??resolveTrack(tl,'interaction');const clips:any[]=op.template==='choice'?op.options.map((option:any)=>({id:rid(option.optionId),type:'button',template:'choice',choiceGroupId:interactionId,label:option.label,rect:option.rect,startTime:op.startTime,duration:op.duration,pauseOnShow:true,enabled:true,relatedMediaClipId})): [{id:interactionId,type:'button',template:op.template,mode:'qte',label:op.label,rect:op.rect,startTime:op.startTime,duration:op.duration,pauseOnShow:false,enabled:true,qte:{input:'click',clickCount:op.clickCount??(op.template==='rapid_click'?2:1),showCountdown:true,showCueLabel:true},relatedMediaClipId}];for(let index=0;index<clips.length;index++){const next=clips[index],prior=existing.find(c=>c.id===next.id);if(prior&&prior.type==='button'){clips[index]={...prior,...next,enabled:prior.enabled,pauseOnShow:prior.pauseOnShow,relatedMediaClipId:op.relatedMediaClipId===undefined?prior.relatedMediaClipId:relatedMediaClipId,...(next.qte?{qte:{...prior.qte,...next.qte,input:prior.qte?.input??next.qte.input,clickCount:op.clickCount??prior.qte?.clickCount??next.qte.clickCount,showCountdown:prior.qte?.showCountdown??true,showCueLabel:prior.qte?.showCueLabel??true}}:{})};}}for(let index=0;index<clips.length;index++){
          const clip=clips[index],config=op.template==='choice'?op.options[index]:op;
          if(config.style===null)delete clip.style;
          else if(config.style!==undefined){clip.style={...clip.style};for(const [key,value]of Object.entries(config.style)){if(value===null)delete clip.style[key];else clip.style[key]=value;}
            if(config.style.backgroundImageAssetId!==undefined){delete clip.style.backgroundImageSrc;if(config.style.backgroundImageAssetId){const asset=requireAsset(config.style.backgroundImageAssetId);requireCondition(asset.type==='image',409,'ASSET_TYPE_MISMATCH','互动背景需要图片素材。');clip.style.backgroundImageSrc=`/api/projects/${projectId}/assets/${asset.id}/content`;}}}
          if(config.achievementActions){clip.achievementActions={success:[],timeout:[],...clip.achievementActions};for(const event of ['success','timeout'])if(config.achievementActions[event]!==undefined)clip.achievementActions[event]=config.achievementActions[event].map((effect:any)=>({...effect,achievementId:rid(effect.achievementId)}));}
          if(config.qte){requireCondition(op.template!=='choice',400,'UNSUPPORTED_EDIT','选择互动不支持 QTE 配置。');clip.qte={...clip.qte};for(const [key,value]of Object.entries(config.qte)){if(value===null)delete clip.qte[key];else clip.qte[key]=value;}}
        }const removedIds=existing.filter(old=>!clips.some(next=>next.id===old.id)).map(old=>old.id);working.graph.edges=working.graph.edges.filter(edge=>edge.source!==sceneId||!removedIds.some(id=>edge.sourceHandle===getTimelineClipOutputHandleId(id)||edge.sourceHandle===getTimelineClipOutputHandleId(id,'timeout')));track.clips.push(...clips);if(op.template==='choice')for(const [index,option]of op.options.entries())setEdge(working,sceneId,getTimelineClipOutputHandleId(clips[index].id),option.targetSceneId?rid(option.targetSceneId):null);else{setEdge(working,sceneId,getTimelineClipOutputHandleId(interactionId),op.successTargetSceneId?rid(op.successTargetSceneId):null);setEdge(working,sceneId,getTimelineClipOutputHandleId(interactionId,'timeout'),op.timeoutTargetSceneId?rid(op.timeoutTargetSceneId):null);}changeIds.add(sceneId);break;}
      case'interaction.remove':{const sceneId=rid(op.sceneId),tl=timeline(working,sceneId),id=rid(op.interactionId),ids=new Set(tl.tracks.flatMap(t=>t.clips).filter(c=>c.type==='button'&&(c.id===id||c.choiceGroupId===id)).map(c=>c.id));requireCondition(ids.size,409,'TARGET_MISSING','互动已删除。');requireCondition(tl.tracks.every(t=>!t.locked||!t.clips.some(c=>ids.has(c.id))),409,'TRACK_LOCKED','互动所在轨道已锁定。');for(const track of tl.tracks)track.clips=track.clips.filter(c=>!ids.has(c.id));working.graph.edges=working.graph.edges.filter(e=>e.source!==sceneId||![...ids].some(x=>e.sourceHandle?.startsWith('activity:'+x+':')||e.sourceHandle===getTimelineClipOutputHandleId(x)||e.sourceHandle===getTimelineClipOutputHandleId(x,'timeout')));changeIds.add(sceneId);break;}
      case'interaction.review':{const tl=timeline(working,rid(op.sceneId)),id=rid(op.interactionId),clips=tl.tracks.flatMap(t=>t.clips).filter(c=>c.type==='button'&&(c.id===id||c.choiceGroupId===id));requireCondition(clips.length,409,'TARGET_MISSING','互动已删除。');requireCondition(tl.tracks.every(t=>!t.locked||!t.clips.some(c=>clips.includes(c))),409,'TRACK_LOCKED','互动所在轨道已锁定。');const current=interactionReviewFingerprint(clips);requireCondition(current===op.expectedReviewFingerprint,409,'TARGET_CHANGED','互动复核指纹已变化。');for(const clip of clips)if(clip.type==='button')delete clip.reviewRequired;changeIds.add(rid(op.sceneId));break;}
      case'reference.upsert':{const id=rid(op.referenceId);const assetIds=op.assetIds as string[];const selected=[...new Set(assetIds)].map(requireAsset);requireCondition(selected.length===assetIds.length,400,'INVALID_ARGUMENT','设定素材不能重复。');const expected=op.category==='voice'?'audio':'image';requireCondition(selected.every(a=>a.type===expected),409,'REFERENCE_UNAVAILABLE','设定素材类型不正确。');const prior=working.references.find(r=>r.id===id);requireCondition(!prior||('schemaVersion'in prior&&prior.schemaVersion===2),409,'UNSUPPORTED_EDIT','旧资料只能在网页迁移。');working.references=[...working.references.filter(r=>r.id!==id),{id,category:op.category,name:op.name,description:op.description,assetIds,schemaVersion:2,details:{}}];break;}
      case'reference.remove':{const id=rid(op.referenceId);requireCondition(working.references.some(r=>r.id===id),409,'TARGET_MISSING','设定已删除。');working.references=working.references.filter(r=>r.id!==id);break;}
    }
  }
  if(operations.some(op=>op.type.startsWith('achievement')||op.type==='activity.upsert'||op.type==='interaction.upsert'))await validateAchievements(client,projectId,working);
  await packageClosure(client,projectId,working.graph.nodes);
  const internal:Operation[]=[];
  const before=source.achievements??emptyAchievements(),after=working.achievements??emptyAchievements();
  for(const definition of after.definitions)if(JSON.stringify(before.definitions.find(d=>d.id===definition.id))!==JSON.stringify(definition))internal.push({type:'achievement.upsert',definition});
  for(const component of after.components)if(JSON.stringify(before.components.find(c=>c.id===component.id))!==JSON.stringify(component))internal.push({type:'achievement-component.upsert',component});
  if(source.title!==working.title)internal.push({type:'project.rename',title:working.title});
  if(JSON.stringify(source.settings)!==JSON.stringify(working.settings))internal.push({type:'project.settings',...working.settings});
  for(const edge of source.graph.edges)if(!working.graph.edges.some(e=>e.source===edge.source&&e.sourceHandle===edge.sourceHandle&&e.target===edge.target))internal.push({type:'edge.disconnect',source:edge.source,sourceHandle:edge.sourceHandle!});
  for(const original of source.graph.nodes)if(!working.graph.nodes.some(n=>n.id===original.id))internal.push({type:'scene.delete',id:original.id});
  for(const current of working.graph.nodes){const original=source.graph.nodes.find(n=>n.id===current.id);if(!original){internal.push({type:'scene.create',id:current.id,kind:current.type!,title:current.data.title??'未命名场景',position:current.position});internal.push({type:'scene.update',id:current.id,kind:current.type!,title:current.data.title??'未命名场景',bodyText:current.data.bodyText??''});internal.push({type:'timeline.replace',id:current.id,timeline:ensureNodeTimeline(current.data.timeline) as unknown as Record<string,unknown>});continue;}if(original.type!==current.type||original.data.title!==current.data.title||original.data.bodyText!==current.data.bodyText)internal.push({type:'scene.update',id:current.id,kind:current.type!,title:current.data.title??'未命名场景',bodyText:current.data.bodyText??''});if(original.position.x!==current.position.x||original.position.y!==current.position.y)internal.push({type:'scene.move',id:current.id,position:current.position});if(JSON.stringify(ensureNodeTimeline(original.data.timeline))!==JSON.stringify(ensureNodeTimeline(current.data.timeline)))internal.push({type:'timeline.replace',id:current.id,timeline:ensureNodeTimeline(current.data.timeline) as unknown as Record<string,unknown>});}
  for(const edge of working.graph.edges)if(!source.graph.edges.some(e=>e.source===edge.source&&e.sourceHandle===edge.sourceHandle&&e.target===edge.target))internal.push({type:'edge.connect',id:edge.id,source:edge.source,sourceHandle:edge.sourceHandle!,target:edge.target});
  if(working.checkpoints&&JSON.stringify(working.checkpoints)!==JSON.stringify(source.checkpoints))internal.push({type:'checkpoints.set',policy:working.checkpoints});
  if(JSON.stringify(source.references)!==JSON.stringify(working.references)){for(const old of source.references)if(!working.references.some(r=>r.id===old.id))internal.push({type:'reference.remove',id:old.id});for(const ref of working.references)if(JSON.stringify(source.references.find(r=>r.id===ref.id))!==JSON.stringify(ref))internal.push({type:'reference.upsert',reference:ref});}
  for(const component of before.components)if(!after.components.some(c=>c.id===component.id))internal.push({type:'achievement-component.remove',id:component.id});
  for(const definition of before.definitions)if(!after.definitions.some(d=>d.id===definition.id))internal.push({type:'achievement.remove',id:definition.id});
  requireCondition(internal.length<=200,413,'RESULT_TOO_LARGE','编辑编译超过 200 条内部命令。');
  return {operations:internal,idMap,preview:working,changes:operations.map((op:any)=>({kind:op.type,objectType:op.type.split('.')[0],objectId:op.sceneId??op.clipId??op.referenceId,description:op.type}))};
}
