import {createHash} from 'node:crypto';
import type {TimelineClip} from '../../app/_types';

// Read and compile must fingerprint the same fields and order, independent of
// the timeline's track ordering or the read API's display ordering.
export function interactionReviewFingerprint(clips:TimelineClip[]){
  const value=clips.filter(clip=>clip.type==='button').map(clip=>({
    id:clip.id,startTime:clip.startTime,duration:clip.duration,
    rect:{x:clip.rect.x,y:clip.rect.y,width:clip.rect.width,height:clip.rect.height},
    targets:clip.activity?.version===2?clip.activity:clip.activity?.targets.map(t=>[t.id,t.rect.x,t.rect.y,t.rect.width,t.rect.height]),
    relatedMediaClipId:clip.relatedMediaClipId,reviewRequired:clip.reviewRequired,
  })).sort((a,b)=>a.id.localeCompare(b.id));
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
