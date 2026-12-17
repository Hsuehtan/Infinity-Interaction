'use client';
import { LockKeyhole, RefreshCw } from 'lucide-react';
import ProjectCover from './ProjectCover';
import type { CloudProject } from './model';
import './review-pages.css';
import { Notice } from '@/app/_components/ui/surface';
import { Toolbar, PageHeader, Card, StatusBadge } from '@/app/_components/ui/surface';
import { useConfirmation } from '@/app/_components/ui/confirmation';
import { Button } from '@/app/_components/ui/button';
import {useCallback,useEffect,useRef,useState} from 'react';
import {ApiError,api} from './client';
import {buildRequestSchema,freezeVersionSchema,type FreezeVersion,type PublishCheck,type VersionSummary} from '../../shared/publishing';
import type {ProjectIssue} from '../../shared/validate-project';
const statusLabels={pending:'私有快照 · 尚未发布',building:'正在构建',ready:'已发布',failed:'构建失败'};
export default function PublishPage({project,projectId,ownerId,revision,unsaved,onLocate}:{project?:CloudProject;projectId:string;ownerId:string;revision:number;unsaved:boolean;onLocate(issue:ProjectIssue):void}){
  const {confirm,confirmation}=useConfirmation(`${ownerId}:${projectId}`);
  const confirming=useRef(false);
  const [check,setCheck]=useState<PublishCheck|null>(null),[versions,setVersions]=useState<VersionSummary[]>([]);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[pending,setPending]=useState<FreezeVersion|null>(null);
  const lock=useRef(false),sequence=useRef(0),mounted=useRef(true);
  const key=`ii:publish-request:${ownerId}:${projectId}`;
  const refresh=useCallback(async()=>{
    const token=++sequence.current;
    const [nextCheck,nextVersions]=await Promise.all([api<PublishCheck>(`/api/projects/${projectId}/publish-check`),api<VersionSummary[]>(`/api/projects/${projectId}/versions`)]);
    if(mounted.current&&sequence.current===token){setCheck(nextCheck);setVersions(nextVersions);}
  },[projectId]);
  useEffect(()=>{
    mounted.current=true;
    try{const raw=sessionStorage.getItem(key);if(raw){const parsed=freezeVersionSchema.safeParse(JSON.parse(raw));if(parsed.success)setPending(parsed.data);else setError('本页上次操作记录无法读取，请先检查已有版本。');}}catch{setError('无法读取本页的发布操作记录，请检查浏览器存储。');}
    void refresh().catch(()=>{if(mounted.current)setError('发布检查载入失败，请重试。');});
    return()=>{mounted.current=false;};
  },[key,refresh]);
  const reload=async()=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await refresh();}catch{setError('发布检查失败，请重试。');}finally{lock.current=false;setBusy(false);}};
  const freeze=async()=>{
    if(lock.current)return;lock.current=true;setBusy(true);setError('');setNotice('');
    const request=pending??{commandId:crypto.randomUUID(),sourceRevision:revision};
    try{
      // Persist before send: a reload or lost acknowledgment must retry this identity.
      sessionStorage.setItem(key,JSON.stringify(request));setPending(request);
    }catch{setError('浏览器无法保留操作标识，尚未提交。请恢复存储后重试。');lock.current=false;setBusy(false);return;}
    try{
      const version=await api<VersionSummary>(`/api/projects/${projectId}/versions`,{method:'POST',body:JSON.stringify(request)});
      try{sessionStorage.removeItem(key);}catch{/* A retained exact retry is harmless. */}
      if(!mounted.current)return;
      setVersions(items=>[version,...items.filter(item=>item.id!==version.id)]);
      setPending(null);setNotice(`版本 ${version.number} 已固定于 r${version.sourceRevision}。构建完成前不会公开。`);
      try{await refresh();}catch{setError('快照已保存，但列表刷新失败。请刷新检查，不要重复创建。');}
    }catch(e){
      if(e instanceof ApiError&&e.status>=400&&e.status<500){try{sessionStorage.removeItem(key);}catch{}if(mounted.current)setPending(null);}
      if(mounted.current)setError(e instanceof Error?e.message:'提交结果尚未确认，请重试同一次操作。');
    }finally{lock.current=false;if(mounted.current)setBusy(false);}
  };
  useEffect(()=>{
    if(!versions.some(version=>version.status==='building'))return;
    let active=true;
    const timer=window.setInterval(()=>{void api<VersionSummary[]>(`/api/projects/${projectId}/versions`).then(items=>{if(active)setVersions(items);}).catch(()=>{if(active)setError('构建状态刷新失败，可点击重新检查。');});},3000);
    return()=>{active=false;window.clearInterval(timer);};
  },[projectId,versions]);
  const build=async(version:VersionSummary)=>{
    if(lock.current||confirming.current)return;
    const buildKey=`ii:publish-build:${ownerId}:${projectId}:${version.id}`;
    let request;
    try{const stored=sessionStorage.getItem(buildKey);request=stored?buildRequestSchema.parse(JSON.parse(stored)):null;}catch{setError('上次发布操作记录无法读取，请保留本页并检查浏览器存储。');return;}
    if(!request){
      confirming.current=true;
      const accepted=await confirm({title:`发布版本 ${version.number}（r${version.sourceRevision}）？`,description:(project?project.title+' · ':'')+'构建成功后，任何持有链接的人都可观看此版本及其引用媒体，无需登录。场景原文、设定和其他素材不会公开。',confirmLabel:'确认发布'});
      confirming.current=false;
      if(!accepted||!mounted.current||lock.current)return;
      request={commandId:crypto.randomUUID(),baseGeneration:version.buildGeneration??0,shareScope:'unlisted' as const};
    }
    try{sessionStorage.setItem(buildKey,JSON.stringify(request));}catch{setError('无法保留发布操作标识，尚未提交。');return;}
    lock.current=true;setBusy(true);setError('');setNotice('');
    try{
      await api(`/api/projects/${projectId}/versions/${version.id}/build`,{method:'POST',body:JSON.stringify(request)});
      try{sessionStorage.removeItem(buildKey);}catch{}
      if(mounted.current){setNotice('发布请求已接受。构建成功后显示作品链接。');try{await refresh();}catch{setError('请求已接受，但状态刷新失败。请重新检查。');}}
    }catch(e){
      if(e instanceof ApiError&&e.status>=400&&e.status<500){try{sessionStorage.removeItem(buildKey);}catch{}}
      if(mounted.current)setError(e instanceof Error?e.message:'发布结果待确认。再次点击会重试相同操作。');
    }finally{lock.current=false;if(mounted.current)setBusy(false);}
  };
  const stale=check?.revision!==revision;
  const existing = versions.filter(v=>v.sourceRevision===revision).sort((a,b)=>b.number-a.number)[0];
  const allowed = !unsaved && !stale && !!check?.canPublish;
  const errors = check?.issues.filter(issue=>issue.severity==='error').length ?? 0;
  const label = unsaved ? '等待保存' : !check ? error?'检查未完成':'正在检查' : stale ? '检查已过期' :
    allowed ? '检查通过' : errors ? `${errors} 项需要修复` : '暂不可发布';
  return <section className="page-content review-page publish-review">
    <PageHeader><h1>发布</h1><Button disabled={busy} onClick={()=>void reload()}><RefreshCw size={16}/>{busy?'正在处理…':'重新检查'}</Button></PageHeader>
    <Card className="publish-source">
      {project&&<ProjectCover project={project}/>}
      <div><h2>{project?.title||'当前项目'}</h2>
        <div>当前草稿 r{revision} <span><LockKeyhole size={15}/>固定后仅自己可见</span></div>
      </div>
    </Card>
    {error&&<Notice tone="danger">{error}</Notice>}
    {notice&&<Notice tone="success">{notice}</Notice>}
    {pending&&<Notice tone="warning">上次固定 r{pending.sourceRevision} 的结果待确认。重试使用同一操作标识。</Notice>}
    {unsaved&&<Notice tone="warning">请先完成作品修改的云端保存。</Notice>}
    <Card className="publication-check" data-ready={allowed}>
      <div>
        <StatusBadge tone={allowed?'success':errors?'danger':'warning'}>{label}</StatusBadge>
        {check&&<span>已检查 r{check.revision} · 引用 {check.assetCount} 个素材{stale?' · 草稿已变化，请重新检查':''}</span>}
      </div>
      {check && check.issues.length>0&&<div className="review-issues">{check.issues.map((issue,index)=>
        <article key={issue.code+index}><StatusBadge tone={issue.severity==='error'?'danger':'warning'}>{issue.severity==='error'?'需要修复':'提醒'}</StatusBadge>
          <span>{issue.message}</span>{issue.nodeId&&<Button size="sm" onClick={()=>onLocate(issue)}>定位问题</Button>}
        </article>)}</div>}
      <Toolbar>
        <span>{existing ? `当前草稿已固定为版本 ${existing.number}` : '固定版本后可确认分享范围并发布。'}</span>
        {existing&&!pending&&<Button variant="primary" onClick={()=>{
          const row=document.getElementById('snapshot-'+existing.id);
          row?.focus();
          row?.scrollIntoView?.({block:'nearest'});
        }}>查看已有版本</Button>}
        <Button variant={existing&&!pending?'secondary':'primary'} disabled={busy||(!pending&&!allowed)} onClick={()=>void freeze()}>
          {pending?'重试固定版本':existing?'另存为新版本':`固定当前版本 r${revision}`}
        </Button>
      </Toolbar>
    </Card>
    <h2>历史版本</h2>
    {!versions.length?<p className="muted">{check?'尚无固定版本。':'正在读取版本记录…'}</p>:<div className="version-table">
      <div aria-hidden className="version-labels"><span>版本</span><span>草稿</span><span>状态与可见范围</span><span>固定时间</span><span>操作</span></div>
      {versions.map(version=><article key={version.id} tabIndex={-1} id={'snapshot-'+version.id}>
        <strong>版本 {version.number}</strong><span>r{version.sourceRevision}</span>
        <StatusBadge tone={version.status==='ready'?'success':version.status==='failed'?'danger':version.status==='building'?'accent':'neutral'}>
          {version.status==='ready'?'已发布 · 持链接可看':statusLabels[version.status]}
        </StatusBadge>
        <time dateTime={version.createdAt}>{new Date(version.createdAt).toLocaleString('zh-CN',{dateStyle:'medium',timeStyle:'short'})}</time>
        <Toolbar>
          {(version.status==='pending'||version.status==='failed')&&<Button size="sm" disabled={busy} onClick={()=>void build(version)}>{version.status==='failed'?'重试发布此版本':'发布此版本'}</Button>}
          {version.url&&<a href={version.url} target="_blank" rel="noreferrer">打开作品</a>}
          {version.status==='ready'&&<a href={'/api/projects/'+projectId+'/versions/'+version.id+'/offline'} download>下载离线播放包</a>}
        </Toolbar>
        {version.error&&<Notice tone="danger">{version.error}</Notice>}
      </article>)}
    </div>}
    {confirmation}
  </section>;
}
