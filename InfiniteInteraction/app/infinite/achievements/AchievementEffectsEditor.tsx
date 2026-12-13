'use client';
import { FormField } from '@/app/_components/ui/surface';
import { Select, Input } from '@/app/_components/ui/input';
import { Button } from '@/app/_components/ui/button';
import { Plus } from 'lucide-react';
import React,{useState,useEffect,useRef} from 'react';
import {achievementActionsSchema,evaluateAchievementFormula,formatAchievementValue,type AchievementActions,type AchievementDefinition,type AchievementEffect} from '../../../shared/achievements';
export default function AchievementEffectsEditor({definitions,actions,qte,onChange}:{definitions:AchievementDefinition[];actions?:AchievementActions;qte:boolean;onChange:(next:AchievementActions)=>void}){
  const [testValues,setTestValues]=useState<Record<string,number>>({});
  const incoming=JSON.stringify(actions??{success:[],timeout:[]});
  const committed=useRef(incoming),[current,setCurrent]=useState<AchievementActions>(actions??{success:[],timeout:[]}),[invalid,setInvalid]=useState('');
  useEffect(()=>{if(incoming!==committed.current){committed.current=incoming;setCurrent(JSON.parse(incoming));setInvalid('');}},[incoming]);
  const commit=(next:AchievementActions)=>{setCurrent(next);const checked=achievementActionsSchema.safeParse(next);if(!checked.success){setInvalid(checked.error.issues[0]?.message??'公式无效。');return;}setInvalid('');committed.current=JSON.stringify(next);onChange(next);};
  return <section className="achievement-effects"><h3>成就变化</h3>{invalid&&<p role="alert" className="error-text">{invalid} 当前输入尚未应用，请修正。</p>}{!definitions.length?<p className="muted">先在左侧「成就」中定义数值指标。</p>:(['success',...(qte?['timeout']:[])] as Array<'success'|'timeout'>).map(outcome=>{
    const effects=current[outcome];const change=(next:AchievementEffect[])=>commit({...current,[outcome]:next});
    return <div key={outcome}><h4>{qte?outcome==='success'?'成功时':'超时失败时':'选择此项时'}</h4>{effects.map((effect,index)=>{
      const definition=definitions.find(d=>d.id===effect.achievementId),x=testValues[effect.achievementId]??definition?.initial??0;
      let preview='';try{const value=evaluateAchievementFormula(effect.formula,x);preview=definition?`结果 ${formatAchievementValue(Math.max(definition.min,Math.min(definition.max,value)))}`:'';}catch(e){preview=e instanceof Error?e.message:'公式无效';}
      const update=(patch:Partial<AchievementEffect>)=>change(effects.map((item,i)=>i===index?{...item,...patch}:item));
      return <div className="achievement-effect" key={index}><FormField>成就<Select value={effect.achievementId} onChange={e=>update({achievementId:e.target.value})}>{definitions.map(d=><option key={d.id} value={d.id} disabled={effects.some((item,i)=>i!==index&&item.achievementId===d.id)}>{d.name}</option>)}</Select></FormField><FormField>变化公式<Input aria-label={`${outcome}公式 ${index+1}`} value={effect.formula} maxLength={256} placeholder="例如 2X+1" onChange={e=>update({formula:e.target.value})}/></FormField><div className="achievement-formula-shortcuts"><Button onClick={()=>update({formula:'X+1'})}>增加</Button><Button onClick={()=>update({formula:'X-1'})}>减少</Button><Button onClick={()=>update({formula:'0'})}>设为</Button><Button onClick={()=>change(effects.filter((_,i)=>i!==index))}>移除</Button></div><FormField>测试 X<Input type="number" step="0.0001" value={x} onChange={e=>setTestValues(v=>({...v,[effect.achievementId]:e.target.valueAsNumber}))}/></FormField><small role="status">{preview}</small></div>;
    })}<Button type="button" disabled={effects.length>=definitions.length} onClick={()=>{const d=definitions.find(d=>!effects.some(e=>e.achievementId===d.id));if(d)change([...effects,{achievementId:d.id,formula:'X+1'}]);}}><Plus size={16}/>添加成就变化</Button></div>;
  })}</section>;
}
