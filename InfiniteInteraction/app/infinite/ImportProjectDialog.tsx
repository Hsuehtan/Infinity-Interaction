'use client';
import './project-ui.css';
import { FormField, Notice } from '@/app/_components/ui/surface';
import { Checkbox } from '@/app/_components/ui/input';
import { FileInput } from '@/app/_components/ui/file-input';
import { Button } from '@/app/_components/ui/button';
import {useEffect,useRef,useState} from 'react';
import * as Dialog from '@/app/_components/ui/dialog';
import {apiForm} from './client';
import type {CloudProject} from './model';

type Issue={severity:'warning'|'error';code:string;message:string;location?:string};
type Relink={assetId:string;name:string;type:'image'|'video'|'audio';location:string};
type Report={title:string;schemaVersion:number;scenes:number;edges:number;assets:number;sourceName:string;sourceBytes:number;format:'json'|'zip';issues:Issue[];canImport:boolean;relinks:Relink[]};
export default function ImportProjectDialog({open,onOpenChange,onImported}:{open:boolean;onOpenChange:(value:boolean)=>void;onImported:(project:CloudProject)=>Promise<void>}){
  const [file,setFile]=useState<File|null>(null),[report,setReport]=useState<Report|null>(null),[busy,setBusy]=useState(false),[confirmed,setConfirmed]=useState(false);
  const [relinks,setRelinks]=useState<Record<string,File>>({});
  const [failure, setFailure] = useState('');
  const [needsCheck, setNeedsCheck] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const ready = !!report?.canImport && !needsCheck;
  const step = ready ? 3 : file ? 2 : 1;
  useEffect(() => { if (failure) errorRef.current?.focus(); }, [failure]);
  const commandId=useRef(crypto.randomUUID());
  const reset=(next:File|null=null)=>{setFile(next);setFailure('');setNeedsCheck(false);setReport(null);setRelinks({});setConfirmed(false);commandId.current=crypto.randomUUID();};
  const submit=async(mode:'preview'|'commit')=>{
    if(!file || busy || (mode === 'commit' && (!ready || !confirmed)))return;
    setBusy(true);
    setFailure('');
    if(mode==='preview'){setConfirmed(false);setNeedsCheck(true);}
    try{
      const data=new FormData();data.set('file',file);for(const [assetId,relink] of Object.entries(relinks))data.set(`relink:${assetId}`,relink);if(mode==='commit')data.set('commandId',commandId.current);
      if(mode==='preview'){
        const checked=await apiForm<Report>('/api/projects/imports/preview',data);
        setReport(checked);
        setNeedsCheck(false);
        if(!checked.canImport)setFailure(checked.issues.find(issue=>issue.severity==='error')?.message || '请先补齐缺失素材或更换工程文件。');
      }
      else {const project=await apiForm<CloudProject>('/api/projects/imports/commit',data);await onImported(project);onOpenChange(false);reset();}
    }catch(error){setFailure(error instanceof Error?error.message:'导入失败，请保留原文件后重试。');}finally{setBusy(false);}
  };
  return <Dialog.Root open={open} onOpenChange={value=>{if(busy)return;onOpenChange(value);if(!value)reset();}}><Dialog.Portal><Dialog.Overlay /><Dialog.Content className="import-dialog project-import">
    <Dialog.Title>导入 OpenFMV 工程</Dialog.Title>
    <ol className="project-import-steps" aria-label="导入进度">
      {['选择文件','工程预检','确认导入'].map((title,index)=><li key={title} aria-current={step===index+1?'step':undefined}><b>{index+1}</b>{title}</li>)}
    </ol>
    <Dialog.Description>支持 .openfmv.json 和 .zip。预检只读取文件，确认后新建项目并备份原文件。</Dialog.Description>
    <FormField>工程文件<FileInput accept=".json,.zip,.openfmv.json,application/json,application/zip" aria-describedby={failure?'import-failure':undefined} disabled={busy} onChange={event=>reset(event.target.files?.[0]??null)}/></FormField>
    {failure&&<Notice id="import-failure" role="alert"><div ref={errorRef} tabIndex={-1}><strong>{ready?'导入未完成':'预检未通过'}</strong><p>{failure}</p></div></Notice>}
    {report&&<div className="import-report" role="status"><h3>{report.title}</h3><p>{report.format.toUpperCase()} · 格式 v{report.schemaVersion} · {report.scenes} 个场景 · {report.edges} 条连线 · {report.assets} 个素材</p>
      {report.issues.length?<div className="validation-list">{report.issues.map((issue,index)=><article className={`validation-item ${issue.severity}`} key={`${issue.code}-${index}`}><span>{issue.severity==='error'?'阻断':'提醒'}</span><p>{issue.message}{issue.location&&<small>位置：{issue.location}</small>}</p></article>)}</div>:<p className="import-ok">预检通过，未发现迁移问题。</p>}
      {!!report.relinks.length&&<section className="import-relinks"><h4>缺失素材补齐</h4><p>选择对应文件后重新预检。补齐文件只会写入新项目。</p>{report.relinks.map(item=><FormField key={item.assetId}>{item.name}（{item.type}）<FileInput accept={`${item.type}/*`} disabled={busy} onChange={event=>{const replacement=event.target.files?.[0];setRelinks(current=>{
        const next = {...current};
        if(replacement)next[item.assetId]=replacement;
        else delete next[item.assetId];
        return next;
      });setFailure('');setNeedsCheck(true);setConfirmed(false);}}/><small>{relinks[item.assetId]?.name||item.location}</small></FormField>)}</section>}
      {ready&&<FormField className="import-confirm"><Checkbox disabled={busy} checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/>我确认导入将创建一个新项目，原文件将保留为私有备份。</FormField>}
    </div>}
    <footer>
      <Dialog.Close asChild><Button type="button" disabled={busy}>取消</Button></Dialog.Close>
      <Button variant={file&&!ready?'primary':'secondary'} type="button" disabled={busy||!file} onClick={()=>void submit('preview')}>
        {busy&&!ready?'正在检查…':failure||report?'重新预检':'开始预检'}
      </Button>
      {ready&&<Button variant="primary" type="button" className="primary" disabled={busy||!confirmed} onClick={()=>void submit('commit')}>{busy?'正在导入…':'确认导入并新建'}</Button>}
    </footer>
  </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
