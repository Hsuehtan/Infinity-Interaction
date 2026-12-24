import React, {useMemo} from 'react';
import type {NodeTimeline} from '../../_types';
import {subtitleRows} from '@/shared/subtitles';

type Props={timeline?:NodeTimeline;time:number;ending?:boolean};
export function SubtitleLayer({timeline,time,ending}:Props) {
  const rows=useMemo(()=>subtitleRows(timeline),[timeline]);
  if(!rows.length)return null;
  return <div data-subtitles="" style={{position:'absolute',inset:0,containerType:'inline-size',zIndex:14,pointerEvents:'none',overflow:'hidden'}}>
    {(['top','bottom'] as const).map(position=>{
      const visible=rows.filter(r=>(r.cue.position??'bottom')===position&&time>=r.from&&time<r.to);
      return visible.length ? <div key={position} style={{position:'absolute',[position]:ending&&position==='bottom'?'27%':'9%',left:'5%',right:'5%',textAlign:'center',fontSize:'clamp(12px,3.3cqw,44px)',lineHeight:1.4,color:'white',fontWeight:500,textShadow:'0 1px 3px black'}}>
        {visible.map(({cue})=><div key={cue.id}><span style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',background:'rgba(0,0,0,.65)',padding:'0.06em .4em',borderRadius:4}}>{cue.text}</span></div>)}
      </div>:null;
    })}
  </div>;
}
export function SubtitleLocator({timeline,time,seek}:Props&{seek:(time:number)=>void}) {
  const rows=useMemo(()=>subtitleRows(timeline),[timeline]);
  if(!rows.length)return null;
  return <select aria-label="定位字幕" title="定位字幕" className="max-w-32 truncate bg-neutral-800 rounded px-1 py-1 text-xs text-white"
    value="" onChange={event=>{const row=rows[Number(event.currentTarget.value)];if(row)seek(Math.ceil(row.from*100)/100)}}>
    <option value="" disabled>字幕 · {rows.length}</option>
    {rows.map(({cue,name,from,to},i)=><option key={cue.id} value={i}>{from<=time&&time<to?'▶ ':''}{name} {from.toFixed(2)}–{to.toFixed(2)}s · {cue.text}</option>)}
  </select>;
}
