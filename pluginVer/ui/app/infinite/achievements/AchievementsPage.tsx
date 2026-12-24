'use client';
import AchievementStart from './AchievementStart';
import { Notice } from '@/app/_components/ui/surface';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/app/_components/ui/tabs';
import { PageHeader, EmptyState, FormField, Toolbar } from '@/app/_components/ui/surface';
import { Button } from '@/app/_components/ui/button';
import { Input, Textarea } from '@/app/_components/ui/input';
import React,{useEffect,useRef,useState} from 'react';
import * as Dialog from '@/app/_components/ui/dialog';
import {Plus,Trophy,Layers,Upload,Undo2,Redo2,Copy,Trash2,ArrowUp,ArrowDown,Eye,EyeOff} from 'lucide-react';
import type {CloudProject,Operation} from '../model';
import {achievementComponentSchema,achievementDefinitionSchema,achievementReferences,componentAchievementIds,emptyAchievements,initialAchievementState,type AchievementComponent,type AchievementDefinition,type AchievementLayer} from '../../../shared/achievements';
import type {OpenFMVAsset} from '../../_types';

import AchievementView from './AchievementView';
import ComponentEditor from './ComponentEditor';
import {dashboardPreset,defaultDefinition} from './presets';
type Draft={kind:'definition';value:AchievementDefinition}|{kind:'component';value:AchievementComponent};
export default function AchievementsPage({project,onRun,registerLeaveGuard,onLocate,onImportSvg}:{onImportSvg?:(file:File)=>Promise<OpenFMVAsset>;project:CloudProject;onRun:(ops:Operation[])=>Promise<boolean>;registerLeaveGuard:(guard:(()=>Promise<boolean>)|null)=>void;onLocate:(nodeId:string,clipId?:string)=>void}){
  const system=project.achievements??emptyAchievements();
  const [tab,setTab]=useState<'definitions'|'components'>('definitions'),[draft,setDraft]=useState<Draft|null>(null),[saved,setSaved]=useState(''),[base,setBase]=useState(''),[error,setError]=useState(''),[saving,setSaving]=useState(false),[uploading,setUploading]=useState('');
  const [past,setPast]=useState<AchievementComponent[]>([]),[future,setFuture]=useState<AchievementComponent[]>([]);
  const [leave,setLeave]=useState<((value:boolean)=>void)|null>(null);
  const fileRef=useRef<HTMLInputElement>(null),mounted=useRef(true),leaveAccepted=useRef(false);
  const dirty=draft!==null&&JSON.stringify(draft.value)!==saved;
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const existing=draft?(draft.kind==='definition'?system.definitions:system.components).find(item=>item.id===draft.value.id):undefined;
  const uses=draft?achievementReferences(system,project.graph,draft.kind,draft.value.id):[];
  const open=(next:Draft|null)=>{setDraft(next);const serialized=next?JSON.stringify(next.value):'';setSaved(serialized);setBase(serialized);setPast([]);setFuture([]);setError('');};
  const save=async()=>{
    if(!draft||saving||uploading)return false;
    const schema=draft.kind==='definition'?achievementDefinitionSchema:achievementComponentSchema;
    const parsed=schema.safeParse(draft.value);if(!parsed.success){setError(parsed.error.issues[0]?.message||'请检查填写内容。');return false;}
    if((existing?JSON.stringify(existing):'')!==base){setError('这项配置已被其他操作改变。当前输入已保留，请重新载入后编辑。');return false;}
    setSaving(true);setError('');
    try{
      const ok=await onRun(draft.kind==='definition'?[{type:'achievement.upsert',definition:draft.value}]:[{type:'achievement-component.upsert',component:draft.value}]);
      if(ok){setSaved(JSON.stringify(draft.value));setBase(JSON.stringify(draft.value));return true;}
      setError('保存未完成，输入已保留。请处理页面顶部的保存错误后重试。');return false;
    }catch(e){setError(e instanceof Error?e.message:'保存失败，请重试。');return false;}finally{setSaving(false);}
  };
  useEffect(()=>{if(dirty)leaveAccepted.current=false;},[dirty,draft]);
  const requestLeave=()=>leaveAccepted.current?Promise.resolve(true):saving||uploading?Promise.resolve(false):!dirty?Promise.resolve(true):new Promise<boolean>(resolve=>setLeave(()=>resolve));
  useEffect(()=>{registerLeaveGuard(requestLeave);return()=>registerLeaveGuard(null);});
  useEffect(()=>{const before=(event:BeforeUnloadEvent)=>{if(dirty){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',before);return()=>window.removeEventListener('beforeunload',before);},[dirty]);
  const attempt=async(action:()=>void)=>{if(await requestLeave())action();};
  const changeComponent=(next:AchievementComponent,history=true)=>{if(draft?.kind!=='component')return;if(history){setPast(p=>[...p,draft.value].slice(-100));setFuture([]);}setDraft({kind:'component',value:next});};
  const create=(section=tab)=>void attempt(()=>{setTab(section);const next=section==='definitions'?{kind:'definition' as const,value:defaultDefinition()}:{kind:'component' as const,value:dashboardPreset(system.definitions)};open(next);setSaved('');setBase('');});
  const copy=()=>{if(!draft)return;void attempt(()=>{const next={...draft,value:{...draft.value,id:crypto.randomUUID(),name:`${draft.value.name} 副本`}} as Draft;open(next);setSaved('');setBase('');});};
  const remove=async()=>{if(!draft||saving)return;if(uses.length){setError('请先解除下列引用，再删除。');return;}if(!existing){open(null);return;}setSaving(true);try{if(await onRun([{type:draft.kind==='definition'?'achievement.remove':'achievement-component.remove',id:draft.value.id}]))open(null);}finally{setSaving(false);}};
  const pendingSvg=useRef<OpenFMVAsset|null>(null);
  useEffect(()=>{
    const asset=pendingSvg.current;
    if(!asset||uploading||!project.assets.some(a=>a.id===asset.id))return;
    pendingSvg.current=null;
    window.dispatchEvent(new CustomEvent('achievement:svg-uploaded',{detail:asset}));
  },[project.assets,uploading]);
  const upload=async(file:File)=>{
    if(draft?.kind!=='component')return;setUploading('正在上传并核验 SVG…');setError('');
    try{if(!onImportSvg)throw new Error('请先将 SVG 导入项目素材。');const asset=await onImportSvg(file);
      if(mounted.current)pendingSvg.current=asset;
    }catch(e){setError(e instanceof Error?e.message:'上传失败，请重试。');}finally{if(mounted.current)setUploading('');}
  };
  const hasItems=system[tab].length>0;
  return <Tabs asChild value={tab} activationMode="manual" onValueChange={next=>void attempt(()=>{setTab(next as typeof tab);open(null);})}><section className="page-content achievement-page">
    <PageHeader as="header" className="achievement-heading">
      <h1>成就</h1>
      {hasItems&&<Button variant="primary" className="primary" onClick={()=>create()} disabled={saving||!!uploading}><Plus size={16}/>新建{tab==='definitions'?'成就':'组件'}</Button>}
    </PageHeader>
    <TabsList className="achievement-tabs" aria-label="成就模块"><TabsTrigger value="definitions"><Trophy size={16}/>成就定义 <small>{system.definitions.length}</small></TabsTrigger><TabsTrigger value="components"><Layers size={16}/>组件设计 <small>{system.components.length}</small></TabsTrigger></TabsList>
    <TabsContent asChild value={tab} forceMount><div className={hasItems?'achievement-workspace':'achievement-workspace achievement-solo'}>
      {!hasItems&&!draft?<AchievementStart project={project} tab={tab} onCreate={()=>create()} onDefine={()=>create('definitions')}/>:<>
      {hasItems&&<aside className="achievement-library" aria-label={tab==='definitions'?'成就列表':'组件列表'}>
      {(tab==='definitions'?system.definitions:system.components).map(item=><Button className={draft?.value.id===item.id?'selected':''} key={item.id} onClick={()=>void attempt(()=>open(tab==='definitions'?{kind:'definition',value:structuredClone(item as AchievementDefinition)}:{kind:'component',value:structuredClone(item as AchievementComponent)}))}>
        {tab==='components'&&<div className="achievement-thumb"><AchievementView component={item as AchievementComponent} system={system} assetUrl={id=>project.assets.find(item=>item.id===id)?.path??''}/></div>}
        <strong>{item.name}</strong><small>{tab==='definitions'?`${(item as AchievementDefinition).min} – ${(item as AchievementDefinition).max}`:componentAchievementIds(item as AchievementComponent).map(id=>system.definitions.find(d=>d.id===id)?.name??'失效绑定').join(' · ')||'尚未绑定成就'}</small>
      </Button>)}
    </aside>}<div className="achievement-detail">
      {!draft?<EmptyState as="div" className="achievement-empty"><Layers size={36}/><h2>{tab==='definitions'?'让选择产生变化':'设计属于故事的成长面板'}</h2><p>{tab==='definitions'?'选择或新建成就，配置名称、初始值和达成目标。':'选择一个组件进行设计，或创建组合成就面板。'}</p></EmptyState>:<>
        <div className="achievement-edit-header"><FormField>名称<Input value={draft.value.name} disabled={saving} maxLength={120} onChange={e=>draft.kind==='component'?changeComponent({...draft.value,name:e.target.value}):setDraft({kind:'definition',value:{...draft.value,name:e.target.value}})}/></FormField><Toolbar as="div" className="achievement-actions"><span className="muted" role="status">{dirty?'未保存修改':'已保存'}</span><Button size="icon" title="复制" aria-label="复制配置" onClick={copy} disabled={saving}><Copy size={16}/></Button><Button size="icon" aria-label="删除配置" onClick={()=>void remove()} disabled={saving||uses.length>0} title={uses.length?'仍被引用，请先解除引用':'删除'}><Trash2 size={16}/></Button><Button onClick={()=>open(existing?{...draft,value:structuredClone(existing)} as Draft:null)} disabled={saving}>重新载入</Button><Button variant="primary" className="primary" onClick={()=>void save()} disabled={saving||!!uploading||!dirty}>{saving?'保存中…':'保存'}</Button></Toolbar></div>
        {error&&<Notice tone="danger" role="alert" className="error-text">{error}</Notice>}
        {draft.kind==='definition'?<fieldset disabled={saving} className="achievement-definition-form"><FormField>说明<Textarea rows={4} maxLength={4000} value={draft.value.description} onChange={e=>setDraft({kind:'definition',value:{...draft.value,description:e.target.value}})}/></FormField><div className="achievement-number-grid">{(['min','max','initial','target'] as const).map((key,index)=><FormField key={key}>{['最小值','最大值','初始值','达成目标'][index]}<Input type="number" step="0.0001" value={draft.value[key]} onChange={e=>setDraft({kind:'definition',value:{...draft.value,[key]:e.target.valueAsNumber}})}/></FormField>)}</div><div className="achievement-note">数值在当前游玩中跨场景保留。达到目标后保持已达成，重开恢复初始值。</div></fieldset>:<>
          <div className="achievement-design-toolbar"><Button size="icon" onClick={()=>{const previous=past.at(-1);if(!previous)return;setPast(p=>p.slice(0,-1));setFuture(f=>[draft.value,...f]);setDraft({kind:'component',value:previous});}} disabled={!past.length||saving} aria-label="撤销组件编辑"><Undo2 size={16}/></Button><Button size="icon" onClick={()=>{const next=future[0];if(!next)return;setPast(p=>[...p,draft.value]);setFuture(f=>f.slice(1));setDraft({kind:'component',value:next});}} disabled={!future.length||saving} aria-label="重做组件编辑"><Redo2 size={16}/></Button><span className="muted">{draft.value.width} × {draft.value.height}</span>{onImportSvg&&<Button onClick={()=>fileRef.current?.click()} disabled={saving||!!uploading}><Upload size={15}/>导入 SVG</Button>}<Input type="file" accept="image/svg+xml,.svg" ref={fileRef} hidden onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void upload(file);}}/>{uploading&&<span role="status">{uploading}</span>}</div>
          <ComponentEditor projectId={project.id} component={draft.value} system={system} assets={project.assets} disabled={saving||!!uploading} onChange={changeComponent} onCommit={before=>{setPast(p=>[...p,before].slice(-100));setFuture([]);}}/>
        </>}
        {!!uses.length&&<div className="achievement-uses"><h2>{draft.kind==='component'?'保存后同步更新以下引用':'使用位置'}</h2>{uses.map((use,index)=><Button key={index} onClick={()=>{if(use.nodeId)onLocate(use.nodeId,use.clipId);else if(use.componentId)void attempt(()=>{const c=system.components.find(c=>c.id===use.componentId);if(c){setTab('components');open({kind:'component',value:structuredClone(c)});}});}}>{use.label}</Button>)}</div>}
      </>}
    </div></>}</div></TabsContent>
    <Dialog.Root open={!!leave} onOpenChange={open=>{if(!open){leave?.(false);setLeave(null);}}}><Dialog.Portal><Dialog.Overlay /><Dialog.Content ><Dialog.Title>保存成就编辑？</Dialog.Title><Dialog.Description>当前修改尚未保存，可以保存后离开、放弃修改或继续编辑。</Dialog.Description>{error&&<Notice tone="danger" className="error-text" role="alert">{error}</Notice>}<footer><Button onClick={()=>{leave?.(false);setLeave(null);}}>继续编辑</Button><Button onClick={()=>{leaveAccepted.current=true;setDraft(null);leave?.(true);setLeave(null);}}>放弃并离开</Button><Button variant="primary" className="primary" disabled={saving} onClick={async()=>{if(await save()){leaveAccepted.current=true;leave?.(true);setLeave(null);}}}>保存并离开</Button></footer></Dialog.Content></Dialog.Portal></Dialog.Root>
  </section></Tabs>;
}
