'use client';
import React, { useId } from 'react';
import { achievementProgress, achievementText, formatAchievementValue, initialAchievementState, type AchievementComponent, type AchievementState, type AchievementSystem } from '../../../shared/achievements';
export default function AchievementView({component,system,state,assetUrl,className}:{component:AchievementComponent;system:AchievementSystem;state?:Pick<AchievementState,'values'|'achieved'>;assetUrl:(id:string)=>string;className?:string}){
  const prefix=useId().replace(/:/g,'');const current=state??initialAchievementState(system);
  return <svg className={className} data-achievement-component={component.id} role="img" aria-label={component.name} viewBox={`0 0 ${component.width} ${component.height}`} width="100%" height="100%" style={{overflow:'visible',pointerEvents:'none'}}>
    <title>{component.name}</title>
    {component.layers.filter(l=>l.visible).map(layer=>{
      const {x,y,width:w,height:h}=layer;
      const transform=`translate(${x} ${y}) rotate(${layer.rotation} ${w/2} ${h/2})`;
      if(layer.type==='svg')return <g key={layer.id} transform={transform} opacity={layer.opacity}><image href={assetUrl(layer.assetId)} width={w} height={h} preserveAspectRatio="xMidYMid meet"/></g>;
      if(layer.type==='text'){
        const text=achievementText(layer.tokens,system,current),anchor=layer.align==='center'?'middle':layer.align==='right'?'end':'start',textX=layer.align==='center'?w/2:layer.align==='right'?w:0;
        return <g key={layer.id} transform={transform} opacity={layer.opacity}><defs><clipPath id={`${prefix}-${layer.id}`}><rect width={w} height={h}/></clipPath></defs><text clipPath={`url(#${prefix}-${layer.id})`} x={textX} y={layer.fontSize} fontSize={layer.fontSize} fontFamily={layer.fontFamily} fill={layer.color} textAnchor={anchor} fontWeight={layer.bold?700:400}>{text.split('\n').map((line,i)=><tspan key={i} x={textX} dy={i?layer.fontSize*1.25:0}>{line||' '}</tspan>)}</text></g>;
      }
      const definition=system.definitions.find(d=>d.id===layer.achievementId),value=definition?(current.values[definition.id]??definition.initial):0,progress=definition?achievementProgress(definition,value):0;
      const label=definition?`${formatAchievementValue(value)} / ${formatAchievementValue(definition.max)}`:'—';
      const gap=Math.min(3,w/(2*layer.segments)),segmentWidth=(w-gap*(layer.segments-1))/layer.segments,radius=Math.max(1,Math.min(w,h)/2-6),circumference=2*Math.PI*radius;
      return <g key={layer.id} transform={transform} opacity={layer.opacity} role="progressbar" aria-label={definition?.name??'未绑定成就'} aria-valuemin={definition?.min} aria-valuemax={definition?.max} aria-valuenow={value}>
        {layer.style==='ring'?<><circle cx={w/2} cy={h/2} r={radius} fill="none" stroke={layer.background} strokeWidth="8"/><circle cx={w/2} cy={h/2} r={radius} fill="none" stroke={layer.color} strokeWidth="8" strokeDasharray={`${circumference*progress} ${circumference}`} transform={`rotate(-90 ${w/2} ${h/2})`} strokeLinecap="round"/></>:
        layer.style==='segments'?Array.from({length:layer.segments},(_,index)=><g key={index}><rect x={index*(segmentWidth+gap)} width={Math.max(1,segmentWidth)} height={h} rx="2" fill={layer.background} stroke={layer.borderColor} strokeWidth={layer.borderWidth}/><rect x={index*(segmentWidth+gap)} width={Math.max(0,segmentWidth*Math.max(0,Math.min(1,progress*layer.segments-index)))} height={h} rx="2" fill={layer.color}/></g>):<><rect width={w} height={h} rx={h/2} fill={layer.background} stroke={layer.borderColor} strokeWidth={layer.borderWidth}/><rect width={w*progress} height={h} rx={h/2} fill={layer.color}/></>}
        {layer.showValue&&<text x={w/2} y={h/2} dominantBaseline="central" textAnchor="middle" fill="#ffffff" fontSize={Math.max(9,Math.min(20,layer.style==='ring'?Math.min(w,h)/6:h*0.5))}>{label}</text>}
      </g>;
    })}
  </svg>;
}
