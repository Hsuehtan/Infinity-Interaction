import type { NodeTimeline, TimelineMediaClip } from '@/app/_types';
import { getTimelineMediaAssetDuration, getTimelineMediaAssetPlaybackId } from '@/app/_features/node-timeline/media-assets';
import { getTimelineMediaPlaybackRate } from '@/app/_features/node-timeline/playback';
import { needsReplacementReview } from '@/shared/replacement-impact';
import type { MediaAsset } from './media-client';

export interface CandidateChange {
  sceneId: string;
  clipId: string;
  startTime: number;
  expectedTimeline: NodeTimeline;
  timeline: NodeTimeline;
}

type Review = { reason:string } | { clip:TimelineMediaClip; reviews:number; timeline:NodeTimeline };

/** Replace one media source in an immutable timeline snapshot, leaving authored edits intact. */
export function reviewCandidate(
  timeline:NodeTimeline,
  clipId:string,
  asset:MediaAsset,
  assets:MediaAsset[],
):Review {
  const clips=timeline.tracks.flatMap(track=>track.clips);
  const track=timeline.tracks.find(item=>item.clips.some(clip=>clip.id===clipId));
  const target=track?.clips.find(clip=>clip.id===clipId);
  if(!target||target.type==='button'||target.type==='achievement'||track?.type!=='media'||clips.filter(clip=>clip.id===clipId).length!==1){
    return {reason:'目标片段已变化，请重新选择。'};
  }
  if(track.locked)return {reason:'目标轨道已锁定，请先在剪辑器中解锁。'};
  if(asset.status!=='ready'||!asset.path)return {reason:'候选素材尚不可用。'};
  if(asset.type!==target.type)return {reason:'只能用同类型的素材替换片段。'};
  if(target.assetId===asset.id)return {reason:'当前片段已使用这份素材。'};
  if(target.sourceAudioEnabled===false||target.sourceVideoClipId||clips.some(c=>c.type==='audio'&&c.sourceVideoClipId===clipId)){
    return {reason:'片段涉及已分离的原声，请在剪辑器中先检查原声关系。'};
  }
  if(target.linkGroupId)return {reason:'片段已与其他片段链接，不能单独替换。'};
  if(target.freezeFrameTime!==undefined)return {reason:'定格片段需保留原始帧，无法单独替换。'};
  const original=assets.find(a=>a.id===target.assetId);
  if(target.type==='video'){
    const oldAudio=original?.metadata?.hasAudio;
    const newAudio=asset.metadata?.hasAudio;
    if(typeof oldAudio!=='boolean'||typeof newAudio!=='boolean')return {reason:'无法确认原声信息，请先核对视频素材。'};
    if(oldAudio!==newAudio)return {reason:'两段视频的原声状态不同，请改选同样有声或无声的视频。'};
  }
  if(target.type!=='image'){
    const duration=getTimelineMediaAssetDuration(asset.metadata);
    const rate=getTimelineMediaPlaybackRate(target);
    const start=target.sourceStart??0;
    const span=target.sourceDuration??target.duration*rate;
    if(!duration||rate!==(target.playbackRate??1)||!Number.isFinite(start)||start<0||!Number.isFinite(span)||span<=0||!Number.isFinite(target.duration)||target.duration<=0){
      return {reason:'无法确认片段的裁剪范围、速度或素材时长。'};
    }
    // The server validates both the playback interval and the reserved source span.
    const end=start+Math.max(span,target.duration*rate);
    if(start>=duration||end>duration+0.001){
      return {reason:`保留原裁剪和速度需要素材覆盖至 ${end.toFixed(2)} 秒，候选仅 ${duration.toFixed(2)} 秒。`};
    }
  }
  const affected=clips.filter(c=>c.type==='button'&&(
    target.type==='audio'?c.relatedMediaClipId===target.id:needsReplacementReview(c,target)
  ));
  const reviewIds=new Set(affected.map(item=>item.id));
  if(timeline.tracks.some(t=>t.locked&&t.clips.some(c=>c.type==='button'&&reviewIds.has(c.id)&&c.reviewRequired!=='position'))){
    return {reason:'关联互动所在轨道已锁定，暂时无法标记位置复核。'};
  }
  const next:TimelineMediaClip={...target,assetId:asset.id,src:asset.path};
  if(!target.name||target.name===original?.name)next.name=asset.name;
  delete next.poster;
  delete next.playbackId;
  const playbackId=getTimelineMediaAssetPlaybackId(asset.metadata);
  if(playbackId)next.playbackId=playbackId;
  return {
    clip:target,
    reviews:affected.length,
    timeline:{
      ...timeline,
      tracks:timeline.tracks.map(t=>({...t,clips:t.clips.map(c=>{
        if(c.id===target.id)return next;
        if(c.type==='button'&&reviewIds.has(c.id))return {...c,reviewRequired:'position' as const};
        return c;
      })})),
    },
  };
}
