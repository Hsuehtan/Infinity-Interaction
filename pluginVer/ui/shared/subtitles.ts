import type {NodeTimeline,TimelineMediaClip} from '../app/_types';

export type Cue = {id:string;type:'subtitle';text:string;startTime:number;duration:number;mediaClipId?:string;position?:'top'|'bottom';enabled?:boolean;hidden?:boolean};
export type SubtitleTrack = {id:string;type:'subtitle';name?:string;hidden?:boolean;disabled?:boolean;enabled?:boolean;clips:Cue[]};
type Row = {cue:Cue;from:number;to:number;name:string};
const visible=(item:{hidden?:boolean;enabled?:boolean;disabled?:boolean})=>!item.hidden && !item.disabled && item.enabled!==false;
export function subtitleRows(timeline?:NodeTimeline):Row[]{
  if(!timeline)return [];
  const tracks=timeline.subtitleTracks??timeline.tracks.filter(t=>String(t.type)==='subtitle') as unknown as SubtitleTrack[];
  if(!tracks.length)return [];
  const sources=new Map<string,TimelineMediaClip>();
  for(const track of timeline.tracks) if(visible(track))for(const c of track.clips)
    if((c.type==='audio'||c.type==='video')&&visible(c))sources.set(c.id,c);
  const rows:Row[]=[];
  for(const track of tracks)if(visible(track))for(const cue of track.clips) {
    if(!visible(cue))continue;
    let from=cue.startTime,to=from+cue.duration;
    if(cue.mediaClipId){
      const source=sources.get(cue.mediaClipId);
      if(!source)continue;
      const start=source.startTime,end=start+source.duration,offset=source.sourceStart??0,rate=source.playbackRate??1;
      if(source.freezeFrameTime!=null){
        if(source.freezeFrameTime<from||source.freezeFrameTime>=to)continue;
        from=start;to=end;
      }else{
        from=Math.max(start,start+(from-offset)/rate);
        const span=(source as {sourceSpan?:number}).sourceSpan??source.sourceDuration??Infinity;
        to=Math.min(end,start+(to-offset)/rate,start+span/rate);
      }
    }
    // Avoid fractional rounding slipping one frame over a shared cue boundary.
    from=Math.round(from*1e6)/1e6;
    to=Math.round(Math.min(to,timeline.duration)*1e6)/1e6;
    if(to>from)rows.push({cue,from,to,name:track.name||'字幕'});
  }
  return rows.sort((a,b)=>a.from-b.from);
}
