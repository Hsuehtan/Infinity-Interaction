'use client';
import React,{useRef} from 'react';
import type {OverlayRect,TimelineAchievementClip} from '../../_types';
import type {AchievementComponent,AchievementSystem} from '../../../shared/achievements';
import AchievementView from './AchievementView';
export default function TimelineAchievementLayer({clip,component,system,projectId,selected,locked,onSelect,onCommit}:{clip:TimelineAchievementClip;component:AchievementComponent;system:AchievementSystem;projectId:string|null;selected:boolean;locked:boolean;onSelect:()=>void;onCommit:(rect:OverlayRect)=>void}){
  const drag=useRef<{x:number;y:number;bounds:DOMRect;rect:OverlayRect;next:OverlayRect;resize:boolean}|null>(null);
  const reset=(element:HTMLDivElement)=>{element.style.left=`${clip.rect.x*100}%`;element.style.top=`${clip.rect.y*100}%`;element.style.width=`${clip.rect.width*100}%`;element.style.height=`${clip.rect.height*100}%`;};
  return <div role="button" tabIndex={0} aria-label={`成就组件 ${component.name}`} className="absolute" style={{zIndex:5,left:`${clip.rect.x*100}%`,top:`${clip.rect.y*100}%`,width:`${clip.rect.width*100}%`,height:`${clip.rect.height*100}%`,opacity:clip.opacity??1,transform:`rotate(${clip.rotation??0}deg)`,outline:selected?'1px solid var(--accent-primary)':undefined,touchAction:'none',cursor:locked?'default':'move'}} onKeyDown={e=>{if(e.key==='Enter')onSelect();}} onPointerDown={e=>{
    e.preventDefault();e.stopPropagation();onSelect();if(locked)return;const bounds=e.currentTarget.parentElement!.getBoundingClientRect();if(!bounds.width||!bounds.height)return;
    drag.current={x:e.clientX,y:e.clientY,bounds,rect:clip.rect,next:clip.rect,resize:(e.target as HTMLElement).hasAttribute('data-achievement-resize')};e.currentTarget.setPointerCapture(e.pointerId);
  }} onPointerMove={e=>{const start=drag.current;if(!start)return;const dx=(e.clientX-start.x)/start.bounds.width,dy=(e.clientY-start.y)/start.bounds.height;
    const next=start.resize?{...start.rect,width:Math.max(0.02,Math.min(1-start.rect.x,start.rect.width+dx)),height:Math.max(0.02,Math.min(1-start.rect.y,start.rect.height+dy))}:{...start.rect,x:Math.max(0,Math.min(1-start.rect.width,start.rect.x+dx)),y:Math.max(0,Math.min(1-start.rect.height,start.rect.y+dy))};start.next=next;
    e.currentTarget.style.left=`${next.x*100}%`;e.currentTarget.style.top=`${next.y*100}%`;e.currentTarget.style.width=`${next.width*100}%`;e.currentTarget.style.height=`${next.height*100}%`;
  }} onPointerUp={()=>{const start=drag.current;drag.current=null;if(start&&JSON.stringify(start.next)!==JSON.stringify(start.rect))onCommit(start.next);}} onPointerCancel={e=>{drag.current=null;reset(e.currentTarget);}}>
    <AchievementView component={component} system={system} assetUrl={id=>`/api/projects/${projectId}/assets/${id}/content`}/>
    {selected&&!locked&&<span data-achievement-resize style={{position:'absolute',right:-4,bottom:-4,width:9,height:9,background:'var(--accent-primary)',border:'1px solid #111',cursor:'nwse-resize'}}/>}
  </div>;
}
