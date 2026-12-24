'use client';
import { Button } from '@/app/_components/ui/button';
import { FormField } from '@/app/_components/ui/surface';
import { Input, Select, Textarea } from '@/app/_components/ui/input';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@/app/_components/ui/dialog';
import type { AppNode } from '../_types';
import type { CloudProject, Operation } from './model';
import { nodeTitle } from './model';
import { freeScenePosition, outputLabel, readView, sceneCards, viewKey } from './story-layout';
import { getNodeOutputs } from '../_utils/timelineOutputEdges';
import './story-canvas.css';
type SceneValues={title:string;kind:AppNode['data']['type'];bodyText:string};
const sameSceneValues=(a:SceneValues,b:SceneValues)=>a.title===b.title&&a.kind===b.kind&&a.bodyText===b.bodyText;
export default function SceneDialog({ project, viewerId, node, outputId, saving, onRun, onClose, registerLeaveGuard, trackDraft, recovery, paused }: {
  trackDraft(operations: Operation[]): void;
  recovery: React.ReactNode;
  paused: boolean;
  project: CloudProject; viewerId?: string; node: AppNode; outputId?: string | null; saving: boolean;
  onRun(operations: Operation[]): Promise<boolean>; onClose(): void;
  registerLeaveGuard?: (guard:(()=>Promise<boolean>)|null)=>void;
}) {
  const server=useMemo(()=>({title:nodeTitle(node),kind:node.data.type,bodyText:node.data.bodyText??''}),[node]);
  const [values,setValues]=useState<SceneValues>(server),[baseline,setBaseline]=useState<SceneValues>(server);
  const dirty=!sameSceneValues(values,baseline),stale=dirty&&!sameSceneValues(server,baseline);
  useEffect(()=>{
    if(dirty)trackDraft([{type:'scene.update',id:node.id,...values}]);
    return ()=>trackDraft([]);
  },[dirty,node.id,values,trackDraft]);
  const [deleting,setDeleting]=useState(false),[failure,setFailure]=useState('');
  useEffect(()=>{
    if(!dirty&&!sameSceneValues(server,baseline)) { setBaseline(server);setValues(server); }
  },[dirty,baseline,server]);
  const [leaving,setLeaving]=useState(false);
  const cards=useMemo(()=>sceneCards(project.graph,readView(viewKey(project.id,viewerId),project.graph)),[project,viewerId]);
  const current=cards.find(card=>card.id===node.id);
  const labels=new Map(cards.map(card=>[card.id,[card.number,card.title,card.context].filter(Boolean).join(' · ')]));
  const pendingLeave=useRef<((allowed:boolean)=>void)|null>(null);
  const accepted=useRef(false);
  function finishLeave(allowed:boolean) {
    accepted.current=allowed;
    const complete=pendingLeave.current;
    pendingLeave.current=null;
    setLeaving(false);
    if(allowed)onClose();
    complete?.(allowed);
  }
  useEffect(()=>{
    registerLeaveGuard?.(()=>{
      if(accepted.current)return Promise.resolve(true);
      if(saving||pendingLeave.current)return Promise.resolve(false);
      if(!dirty){onClose();return Promise.resolve(true);}
      return new Promise<boolean>(resolve=>{pendingLeave.current=resolve;setLeaving(true);});
    });
    return ()=>registerLeaveGuard?.(null);
  },[dirty,saving,onClose,registerLeaveGuard]);
  useEffect(()=>()=>{pendingLeave.current?.(false);pendingLeave.current=null;},[]);
  const close=()=>{
    if(saving)return;
    if(leaving){finishLeave(false);return;}
    if(deleting){setDeleting(false);return;}
    if(dirty)setLeaving(true);
    else onClose();
  };
  useEffect(()=>{
    if(!dirty)return;
    function beforeUnload(event:BeforeUnloadEvent){event.preventDefault();event.returnValue='';}
    window.addEventListener('beforeunload',beforeUnload);
    return()=>window.removeEventListener('beforeunload',beforeUnload);
  },[dirty]);
  async function save(){
    if(saving||stale||paused)return;
    setFailure('');
    const submitted={...values,title:values.title.trim()};
    if(!submitted.title){setFailure('请填写场景名称。');finishLeave(false);return;}
    try {
      if(await onRun([{type:'scene.update',id:node.id,title:submitted.title,bodyText:submitted.bodyText,kind:submitted.kind}])){
        setBaseline(submitted);finishLeave(true);return;
      }
    } catch { /* Retain the form and prevent browser navigation on a rejected save. */ }
    setFailure('保存未完成，当前输入仍保留，请重试。');
    finishLeave(false);
  }
  const reload=()=>{setValues(server);setBaseline(server);setFailure('');};
  const outputRefs = useRef(new Map<string,HTMLSelectElement>());
  useEffect(() => { if (outputId) outputRefs.current.get(outputId)?.focus(); },[outputId]);
  const incoming = project.graph.edges.filter(edge => edge.target === node.id);
  const outputs = getNodeOutputs(node);
  return <Dialog.Root open onOpenChange={open => { if (!open) close(); }}><Dialog.Portal>
    <Dialog.Overlay  /><Dialog.Content className="scene-dialog" onOpenAutoFocus={event => { if (outputId) { event.preventDefault(); outputRefs.current.get(outputId)?.focus(); } }}>
      <Dialog.Title>{leaving ? '保存场景资料？' : deleting ? '删除场景' : '场景资料'} <small>{current?.number}</small></Dialog.Title>
      <Dialog.Description>{leaving ? '放弃修改会丢失未保存的名称、类型和原文。已经保存的出口设置会保留。' : deleting ? '受影响的入口将断开，需重新设置去向。删除可通过撤销恢复。' : '名称、类型和原文需要保存。更改出口会立即生效，并与剪辑同步。'}</Dialog.Description>
      {recovery}
      {leaving ? <footer>
        <Button disabled={saving} onClick={()=>finishLeave(false)}>继续编辑</Button>
        <Button disabled={saving} variant="destructive" onClick={()=>finishLeave(true)}>放弃修改</Button>
        <Button disabled={saving||stale||paused} variant="primary" onClick={()=>void save()}>保存并关闭</Button>
      </footer> : deleting ? <><p>将删除“{nodeTitle(node)}”。以下 {incoming.length} 个入口受到影响：</p><ul className="scene-reference-list">{incoming.map(edge => {
        const source = project.graph.nodes.find(item => item.id === edge.source);
        const output = source && getNodeOutputs(source).find(item => item.id === edge.sourceHandle);
        return <li key={edge.id}>{source ? labels.get(source.id) : '已删除场景'} → {output ? outputLabel(output) : '已失效出口'}</li>;
      })}</ul><footer><Button disabled={saving} onClick={() => setDeleting(false)}>取消</Button><Button variant="destructive" className="danger" disabled={saving||paused} onClick={async()=>{ if(await onRun([{type:'scene.delete',id:node.id}])) onClose(); }}>确认删除</Button></footer></> : <>
        <form onSubmit={event=>{event.preventDefault();void save();}}>
          {(stale||failure)&&<p role="alert" className="error-text">{stale?'场景资料已在其他操作中变化。当前输入仍保留，请重新载入后再编辑。':failure}{stale&&<> <Button type="button" onClick={reload}>重新载入</Button></>}</p>}
          <div className="story-identity">
            <FormField>名称<Input aria-label="场景名称" value={values.title} disabled={saving} onChange={event=>setValues({...values,title:event.target.value})} required maxLength={120} /></FormField>
            <FormField>类型<Select aria-label="场景类型" value={values.kind} disabled={saving} onChange={event=>setValues({...values,kind:event.target.value as SceneValues['kind']})}><option value="start">开始</option><option value="scene">场景</option><option value="end">结局</option></Select></FormField>
          </div>
          <FormField>原文<Textarea aria-label="场景原文" rows={3} value={values.bodyText} disabled={saving} onChange={event=>setValues({...values,bodyText:event.target.value})} maxLength={100000}/></FormField>
          <Button variant="primary" className="primary" disabled={saving||stale||paused}>保存资料</Button>
        </form>
        {!!outputs.length && <section aria-label="故事出口"><h3>故事出口</h3>{outputs.map((output,index)=>{
          const target = project.graph.edges.find(edge=>edge.source===node.id && edge.sourceHandle===output.id)?.target ?? '';
          const missing = target && !project.graph.nodes.some(item=>item.id===target);
          return <div className="scene-output-row" key={output.id}><FormField>{outputLabel(output)}<Select aria-label={outputLabel(output)} ref={element=>{if(element) outputRefs.current.set(output.id,element);else outputRefs.current.delete(output.id);}} disabled={saving||paused} value={target} onChange={event=>void onRun(event.target.value ? [{type:'edge.connect',id:crypto.randomUUID(),source:node.id,sourceHandle:output.id,target:event.target.value}] : [{type:'edge.disconnect',source:node.id,sourceHandle:output.id}])}>
            <option value="">{output.kind==='default'&&!current?.rows.some(row=>row.id===output.id)?'等待互动 · 可添加默认去向':'请选择结果场景'}</option>{missing && <option value={target}>已删除的目标（待修复）</option>}{project.graph.nodes.map(item=><option key={item.id} value={item.id}>{labels.get(item.id)}{item.id===node.id?'（回到本场景）':''}</option>)}
          </Select></FormField><Button disabled={saving||paused} onClick={()=>{
            const id=crypto.randomUUID();void onRun([{type:'scene.create',id,kind:'scene',title:`场景 ${project.graph.nodes.length+1}`,position:freeScenePosition(cards,{x:node.position.x+360,y:node.position.y+index*154})},{type:'edge.connect',id:crypto.randomUUID(),source:node.id,sourceHandle:output.id,target:id}]);
          }}>新建下一幕</Button>{target && <Button disabled={saving||paused} onClick={()=>void onRun([{type:'edge.disconnect',source:node.id,sourceHandle:output.id}])}>断开</Button>}</div>;
        })}</section>}
        <p className="muted">复制会保留媒体、互动和出口，并生成独立身份。开始场景的副本为普通场景。</p>
        <footer><Button variant="destructive" className="danger" disabled={saving||dirty||paused} title={dirty?"请先保存资料后再删除":undefined} onClick={()=>setDeleting(true)}>删除</Button><Button disabled={saving||dirty||paused} title={dirty?'请先保存资料后再复制':undefined} onClick={async()=>{if(await onRun([{type:'scene.copy',sourceId:node.id,id:crypto.randomUUID(),position:freeScenePosition(cards,{x:node.position.x+360,y:node.position.y},current?.height)}])) onClose();}}>复制场景</Button><Button disabled={saving} onClick={close}>关闭</Button></footer>
      </>}
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
