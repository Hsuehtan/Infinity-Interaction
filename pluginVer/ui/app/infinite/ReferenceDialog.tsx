'use client';
import { Notice } from '@/app/_components/ui/surface';
import { FormField } from '@/app/_components/ui/surface';
import { Input, Textarea } from '@/app/_components/ui/input';
import { Select } from '@/app/_components/ui/input';
import './reference-dialog.css';
import { Link2Off, AudioLines, ImageIcon, X } from 'lucide-react';
import { Button } from '@/app/_components/ui/button';
import {useEffect,useRef,useState} from 'react';
import * as Dialog from '@/app/_components/ui/dialog';
import type {CloudProject,Operation,Reference,ReferenceEditorInput} from './model';

const imageKinds=new Set(['person','scene','prop']);
const labels:Record<Reference['category'],string>={person:'人物',scene:'场景',voice:'音色',prop:'道具'};
export default function ReferenceDialog({project,reference,saving,onRun,onClose,trackDraft}:{project:CloudProject;reference:ReferenceEditorInput;saving:boolean;onRun(operations:Operation[]):Promise<boolean>;onClose():void;trackDraft:(ops:Operation[])=>void}) {
  const returnFocus=useRef<HTMLElement|null>(typeof document!=='undefined'&&document.activeElement instanceof HTMLElement?document.activeElement:null);
  const [initial]=useState(()=>project.references.find(item=>item.id===reference.id));
  const [values,setValues]=useState(()=>({...reference,assetIds:[...reference.assetIds]}));
  const [failure,setFailure]=useState('');
  useEffect(()=>{
    trackDraft([{type:'reference.upsert',reference:{...values,schemaVersion:2,details:{}} as Reference}]);
    return ()=>trackDraft([]);
  },[values,trackDraft]);
  const existing=project.references.find(item=>item.id===reference.id);
  const missing=!!initial&&!existing;
  const stale=!!initial&&!!existing&&JSON.stringify(initial)!==JSON.stringify(existing);
  const category=values.category,ids=values.assetIds;
  const assets=new Map(project.assets.map(asset=>[asset.id,asset]));
  const expected=imageKinds.has(category)?'image':'audio';
  const categories:Reference['category'][]=['person','scene','voice','prop'];
  const kindLabel=expected==='image'?'图片':'音频';
  const available=[...assets.values()].filter(asset=>asset.type===expected&&!asset.metadata?.missing&&!ids.includes(asset.id));
  const hasIncompatible=ids.some(id=>assets.get(id)?.type!==expected||assets.get(id)?.metadata?.missing);
  const close=()=>{if(!saving){const target=returnFocus.current;onClose();if(target?.isConnected)queueMicrotask(()=>{if(target.isConnected)target.focus();});}};
  const changeIds=(next:string[])=>setValues(previous=>({...previous,assetIds:[...new Set(next)]}));
  return <Dialog.Root open onOpenChange={open=>{if(!open)close();}}><Dialog.Portal><Dialog.Overlay /><Dialog.Content className="reference-dialog" onCloseAutoFocus={event=>{if(returnFocus.current?.isConnected){event.preventDefault();returnFocus.current.focus();}}}>
    <header><Dialog.Title>{existing?'编辑设定':'新建设定'}</Dialog.Title><Dialog.Close asChild><Button size="sm" variant="ghost" aria-label="关闭设定" disabled={saving}><X size={18}/></Button></Dialog.Close></header>
    <Dialog.Description className="sr-only">保存项目内的创作参考。文件仍留在素材库，移除这里只解除设定关联。</Dialog.Description>
    <form onSubmit={async event=>{
      event.preventDefault();setFailure('');if(missing||stale)return;
      const name=values.name.trim(),description=values.description.trim();
      if(!name){setFailure('请填写名称。');return;}
        if(!description){setFailure('请填写简介。');return;}
        if(ids.length===0){setFailure('请至少选择一个主体文件。');return;}
        if(ids.some(id=>assets.get(id)?.type!==expected||assets.get(id)?.metadata?.missing)){setFailure(`请仅选择${expected==='image'?'图片':'音频'}素材，且确保文件仍在工程目录中。`);return;}
        const next:Reference={schemaVersion:2,id:reference.id,category,name,description,assetIds:ids,details:{}};
      try{if(await onRun([{type:'reference.upsert',reference:next}])){onClose();}else setFailure('保存未完成，输入仍保留。请检查本地工程后重试。');}catch{setFailure('保存失败，输入仍保留。请重试。');}
    }}>
      <>{missing&&<Notice tone="danger" role="alert">此设定已从项目删除，请关闭后重新选择。</Notice>}{stale&&<Notice tone="danger" role="alert">此设定已在其他页面更新，请关闭后重新打开。</Notice>}</>{failure&&<Notice tone="danger" role="alert" className="error-text">{failure}</Notice>}
      <div className="reference-details">
      <div className="reference-category"><span>分类</span>
        <div role="radiogroup" aria-label="分类">
          {categories.map(kind=><label key={kind}>
            <Input type="radio" name="category" value={kind} checked={category===kind} disabled={saving}
             onChange={()=>{setFailure('');setValues(previous=>({...previous,category:kind}));}}/>
            <span>{labels[kind]}</span>
          </label>)}
        </div>
      </div>
      <FormField>名称<Input name="name" value={values.name} onChange={event=>setValues(previous=>({...previous,name:event.target.value}))} required maxLength={120} disabled={saving}/></FormField>
      <FormField>简介<Textarea name="description" rows={4} value={values.description} onChange={event=>setValues(previous=>({...previous,description:event.target.value}))} maxLength={10000} disabled={saving} required/></FormField>
      </div>
      <section className="reference-files" aria-label="主体文件">
        <h3>{category==='voice'?'音色文件':'主体文件'} <span className="reference-count">
          {ids.length?`已关联 ${ids.length} 个`:''}{ids.length?' · ':''}{`可选${kindLabel} ${available.length} 个`}
        </span></h3>
        {hasIncompatible&&<Notice tone="warning">此分类只支持{kindLabel}。请解除不匹配或已缺失的文件引用后重新选择，或切回原分类。名称和简介已保留。</Notice>}
        {ids.map(id=>{const asset=assets.get(id);return <div className="reference-file" key={id}>{asset?.type==='image'&&<img src={asset.path} alt={asset.name} loading="lazy"/>}{asset?.type==='audio'&&<audio controls preload="none" src={asset.path} aria-label={asset.name}/>}<span title={String(asset?.metadata?.localPath??id)}>{asset?.name??`缺失素材 ${id}`}<br/><small>{id} · {String(asset?.metadata?.localDigest??'文件缺失').slice(0,10)}</small></span>
          {ids[0]===id?<strong>首选</strong>:<Button size="sm" type="button" disabled={saving} onClick={()=>changeIds([id,...ids])}>设为首选</Button>}<Button variant="ghost" size="sm" type="button" onClick={()=>changeIds(ids.filter(value=>value!==id))} disabled={saving}><Link2Off size={16}/>解除引用</Button></div>;})}
        <div className="reference-add">
          {available.length>0?<FormField><Select aria-label="从当前项目素材库选择" value="" onChange={event=>{const id=event.currentTarget.value;if(id)changeIds([...ids,id]);}} disabled={saving}>
              <option value="" disabled>从素材库选择{kindLabel}</option>
              {available.map(asset=><option key={asset.id} value={asset.id}>{asset.name} · {asset.id} · {String(asset.metadata?.localDigest??'').slice(0,10)}</option>)}
            </Select></FormField>:
          <p className="muted" role="status">{expected==='image'?<ImageIcon size={24}/>:<AudioLines size={28}/>}{ids.some(id=>assets.get(id)?.type===expected)?'同类素材已全部关联':'素材库暂无'+kindLabel}</p>}
        </div>
        {ids.length>1&&<p className="muted">复用时默认只取首选文件。切换首选不会替换已使用的镜头。</p>}
      </section>
      <footer><Button type="button" onClick={close} disabled={saving}>取消</Button><Button variant="primary" className="primary" disabled={saving||missing||stale||(hasIncompatible)}>保存</Button></footer>
    </form>
  </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
