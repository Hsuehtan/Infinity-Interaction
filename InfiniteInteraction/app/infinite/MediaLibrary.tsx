'use client';
import { Notice } from '@/app/_components/ui/surface';
import { PageHeader, FormField, Card, Toolbar, EmptyState, StatusBadge, LoadingState } from '@/app/_components/ui/surface';
import { Button } from '@/app/_components/ui/button';
import * as Dialog from '@/app/_components/ui/dialog';
import { useConfirmation } from '@/app/_components/ui/confirmation';
import type { NodeTimeline } from '@/app/_types';
import { reviewCandidate, type CandidateChange } from './media-candidate';
import { Input, Select, Checkbox } from '@/app/_components/ui/input';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Upload, Film, Image as ImageIcon, Music, Search, Check, ChevronLeft, ChevronRight, Layers, X } from 'lucide-react';
import { api } from './client';
import { uploadMedia, type MediaAsset, type MediaListing } from './media-client';
import './media-library.css';

type AssetUse = NonNullable<MediaAsset['usage']>['draft'][number];
interface MediaLibraryProps {
  projectId: string;
  onReady: (assets: MediaAsset[]) => void;
  onAdopt: (asset: MediaAsset) => Promise<void>;
  onLocate?: (usage: AssetUse) => void;
  canAdopt: boolean;
  targetName?: string;
  targetTime?: number;
  targetId?: string;
  targetTimeline?: NodeTimeline;
  onReplace?: (change:CandidateChange)=>Promise<void>;
  focusAssetId?: string | null;
  onClearFocus?: () => void;
}
const categories = [['all','全部'],['video','视频'],['image','图片'],['audio','音频']];
const stateLabel = { pending:'等待上传', processing:'核验中', ready:'可使用', failed:'核验失败' };
export default function MediaLibrary({ projectId, onReady, onAdopt, onLocate, canAdopt, targetName, targetTime, targetId, targetTimeline, onReplace, focusAssetId, onClearFocus }: MediaLibraryProps) {
  const [candidates,setCandidates]=useState<string[]>([]);
  const [comparing,setComparing]=useState(false);
  const [selectedId,setSelectedId]=useState('');
  const [previewId,setPreviewId]=useState('');
  const [adoptError,setAdoptError]=useState('');
  const [fetchError,setFetchError]=useState('');
  const adopting=useRef(false);
  const {confirm,prompt,confirmation}=useConfirmation(projectId);
  const editing=useRef(false);
  const previewTrigger=useRef<HTMLElement|null>(null);
  const [listing,setListing] = useState<MediaListing>(), [error,setError] = useState(''), [progress,setProgress] = useState('');
  const [filter,setFilter] = useState('all'), [search,setSearch] = useState(''), [busy,setBusy] = useState(false);
  const readyRef = useRef(onReady); readyRef.current = onReady;
  const input = useRef<HTMLInputElement>(null), retryId = useRef<string | undefined>(undefined);
  const mounted = useRef(true);
  const refresh = useCallback(async () => {
    const data = await api<MediaListing>(`/api/projects/${projectId}/assets`);
    if (!mounted.current) return;
    setFetchError(''); setListing(data); readyRef.current(data.assets.filter(a => a.status === 'ready'));
  },[projectId]);
  useEffect(() => { mounted.current = true; void refresh().catch(e => setFetchError(e.message)); const timer = setInterval(() => void refresh().catch(e => setFetchError(e.message)),3000); return () => { mounted.current=false; clearInterval(timer); }; },[refresh]);
  const upload = async (files:File[]) => {
    setBusy(true); setError('');
    try { for (const file of files) { await uploadMedia(projectId,file,setProgress,retryId.current); retryId.current=undefined; await refresh(); } }
    catch (e) { setError(e instanceof Error ? e.message : '上传失败，请重试。'); }
    finally { setBusy(false); setProgress(''); if (input.current) input.current.value=''; }
  };
  const editAsset=async(asset:MediaAsset,action:'rename'|'archive')=>{
    if(editing.current||busy)return;
    editing.current=true;
    if(action==='rename'){
      await prompt({title:'重命名素材',description:'修改素材库中的显示名称，不影响已有引用。',input:{label:'素材名称',defaultValue:asset.name},confirmLabel:'保存名称',onAccept:async name=>{
        setBusy(true);setError('');
        try{await api(`/api/projects/${projectId}/assets/${asset.id}`,{method:'PATCH',body:JSON.stringify({commandId:crypto.randomUUID(),action,name})});await refresh();}
        finally{if(mounted.current)setBusy(false);}
      }});
      editing.current=false;return;
    }
    if(action==='archive'&&!await confirm({title:'移除素材',description:`从素材库移除“${asset.name}”？文件不会被永久删除。`,confirmLabel:'移除',destructive:true})){editing.current=false;return;}
    if(!mounted.current){editing.current=false;return;}
    setBusy(true);setError('');try{await api(`/api/projects/${projectId}/assets/${asset.id}`,{method:'PATCH',body:JSON.stringify({commandId:crypto.randomUUID(),action})});await refresh();}catch(e){setError(e instanceof Error?e.message:'素材操作失败。');}finally{editing.current=false;setBusy(false);}
  };
  const assets=listing?.assets??[];
  const rows=assets.filter(a=>(!focusAssetId||a.id===focusAssetId)&&(filter==='all'||a.type===filter)&&a.name.toLowerCase().includes(search.trim().toLowerCase()));
  const readyById=new Map(assets.filter(a=>a.status==='ready').map(a=>[a.id,a]));
  const picked=candidates.flatMap(id=>readyById.get(id)??[]);
  const candidateIds=new Set(picked.map(item=>item.id));
  const sequence=comparing?picked:rows.filter(a=>a.status==='ready');
  const position=sequence.findIndex(a=>a.id===previewId);
  const preview=sequence[position];
  const category=categories.find(([key])=>key===filter)?.[1];
  const EmptyIcon=search.trim()?Search:filter==='audio'?Music:filter==='video'?Film:ImageIcon;
  const startUpload=(retry?:string)=>{
    retryId.current=retry;
    input.current?.click();
  };
  const select=(asset:MediaAsset)=>{
    setPreviewId(asset.id);
    setSelectedId(asset.id);
    setAdoptError('');
  };
  const openPreview=(trigger:HTMLElement,asset:MediaAsset,compare=false)=>{
    previewTrigger.current=trigger;
    setComparing(compare);
    select(asset);
  };
  const move=(step:number)=>{
    const asset=sequence[position+step];
    if(asset&&!busy)select(asset);
  };
  const adopt=async(asset:MediaAsset,replacement?:CandidateChange)=>{
    if(adopting.current||busy||!canAdopt)return;
    adopting.current=true;
    setAdoptError('');
    setBusy(true);
    try {
      if(replacement){
        if(!onReplace||replacement.sceneId!==targetId||JSON.stringify(targetTimeline)!==JSON.stringify(replacement.expectedTimeline)){
          throw new Error('目标场景已变化，请重新选择片段。');
        }
        await onReplace(replacement);
      }else await onAdopt(asset);
    }
    catch(e){setAdoptError(e instanceof Error?e.message:'采用失败，请重试。');}
    finally{adopting.current=false;if(mounted.current)setBusy(false);}
  };
  const target=targetName?
    <>添加到「{targetName}」{targetTime==null?'已有片段之后':` · 插入点 ${targetTime.toFixed(2)} 秒`}{!canAdopt&&' · 请等待项目保存完成。'}</>:
    <>先在故事画布创建并选择场景，即可采用素材。</>;

  return <section className="page-content media-library" onDragOver={e=>e.preventDefault()} onDrop={e=>{
    e.preventDefault();
    if(!busy&&listing&&e.dataTransfer.files.length){
      retryId.current=undefined;
      void upload(Array.from(e.dataTransfer.files));
    }
  }}>
    <PageHeader as="div" className="page-title">
      <div><h1>素材库</h1><p className="muted">可拖入视频、图片或音频。{listing&&`单个文件上限 ${Math.round(listing.limits.maxBytes/1048576)} MB，视频或音频最长 ${listing.limits.maxSeconds} 秒。`}</p></div>
      <Button variant="primary" className="primary" disabled={busy||!listing} onClick={()=>startUpload()}><Upload size={16}/>{progress||'上传素材'}</Button>
    </PageHeader>
    <Input ref={input} type="file" multiple hidden aria-label="上传项目素材" accept={listing?.limits.mimeTypes.join(',')} onChange={e=>void upload(Array.from(e.target.files??[]))}/>
    {focusAssetId&&<p className="muted">正在查看生成结果素材及其引用位置。<Button type="button" onClick={()=>{setFilter('all');setSearch('');onClearFocus?.();}}>显示全部素材</Button></p>}
    {fetchError&&<Notice tone="danger">{fetchError} <Button size="sm" onClick={()=>void refresh().catch(e=>setFetchError(e.message))}>重试</Button></Notice>}
    {(error||(!preview&&adoptError))&&<Notice tone="danger" className="error-text">{error||adoptError}</Notice>}
    <div className="media-filters">
      <div className="tabs">{categories.map(([key,label])=><Button key={key} aria-pressed={filter===key} className={filter===key?'active':''} onClick={()=>setFilter(key)}>{label}</Button>)}</div>
      <div className="media-search-wrap">
        <FormField className="media-search"><Search size={16}/><Input aria-label="搜索素材" placeholder="搜索素材名称" value={search} onChange={e=>setSearch(e.target.value)}/></FormField>
        {search&&<Button size="sm" variant="ghost" aria-label="清空搜索" onClick={()=>setSearch('')}><X size={14}/></Button>}
      </div>
    </div>
    {picked.length>0&&<Toolbar className="media-candidates">
      <strong><Layers size={16}/>候选素材 · {picked.length}</strong>
      <div>{picked.map(asset=><Button key={asset.id} size="sm" variant="ghost" aria-label={`移出候选 ${asset.name}`} onClick={()=>setCandidates(ids=>ids.filter(id=>id!==asset.id))}><span>{asset.name}</span><X size={13}/></Button>)}</div>
      <Button size="sm" variant="ghost" onClick={()=>setCandidates([])}>清空候选</Button>
      <Button size="sm" disabled={busy} onClick={e=>openPreview(e.currentTarget,picked[0],true)}>对比候选</Button>
    </Toolbar>}
    {!!rows.length&&<p className="media-target muted">{target}</p>}
    <div className="media-grid">{rows.map(asset=>{
      const use=asset.usage;
      const used=!!(use&&(use.draft.length||use.publishedVersions||use.generatedJobs||use.generationReferences||use.historyCommands));
      const isCandidate=candidateIds.has(asset.id);
      return <Card as="article" className="media-card" key={asset.id} data-current={asset.id===selectedId}>
        <div className="media-cover-wrap">
          <Button variant="surface" className="media-cover" disabled={asset.status!=='ready'} onClick={event=>openPreview(event.currentTarget,asset)} aria-label={`预览 ${asset.name}`}>
            <MediaThumbnail asset={asset}/>
            {!!asset.metadata?.duration&&<span className="media-duration">{durationLabel(Number(asset.metadata.duration))}</span>}
          </Button>
          {asset.status==='ready'&&<Button size="sm" className="media-pick" aria-label={`${isCandidate?'移出':'加入'}候选 ${asset.name}`} aria-pressed={isCandidate} onClick={()=>setCandidates(ids=>isCandidate?ids.filter(id=>id!==asset.id):[...ids,asset.id])}>
            {isCandidate?<Check size={15}/>:<Layers size={15}/>}
          </Button>}
        </div>
        <div className="media-card-body">
          <h2 title={asset.name}>{asset.name}</h2>
          <p className="muted"><StatusBadge tone={asset.status==='ready'?'success':asset.status==='failed'?'danger':'neutral'}>{stateLabel[asset.status]}</StatusBadge><Metadata asset={asset}/></p>
          {used&&use&&<details>
            <summary>已被{use.draft.length?'项目':'历史或发布版本'}引用，无法移除</summary>
            <ul>
              {use.draft.map((usage,index)=><li key={`${usage.kind}-${index}`}>{usage.label} {onLocate&&(usage.nodeId||usage.referenceId)&&<Button size="sm" variant="link" onClick={()=>onLocate(usage)}>定位</Button>}</li>)}
              {!!use.publishedVersions&&<li>{use.publishedVersions} 个固定发布版本</li>}
              {!!use.generatedJobs&&<li>{use.generatedJobs} 条生成任务历史</li>}
              {!!use.generationReferences&&<li>{use.generationReferences} 条生成任务使用为参考图</li>}
              {!!use.historyCommands&&<li>{use.historyCommands} 条可撤销操作历史</li>}
            </ul>
          </details>}
          {asset.error&&<Notice tone="danger" className="error-text">{asset.error}</Notice>}
          <Toolbar as="div" className="page-actions">
            <Button size="sm" variant="ghost" disabled={busy} onClick={()=>void editAsset(asset,'rename')}>重命名</Button>
            <Button size="sm" variant="ghost" disabled={busy||used} onClick={()=>void editAsset(asset,'archive')}>移除</Button>
            {asset.status==='ready'&&<Button size="sm" disabled={!canAdopt||busy} onClick={()=>void adopt(asset)}>添加到当前场景</Button>}
            {asset.status==='pending'&&<Button size="sm" disabled={busy} onClick={()=>startUpload(asset.id)}>重新选择原文件上传</Button>}
          </Toolbar>
        </div>
      </Card>;
    })}</div>
    {!listing&&!fetchError&&<LoadingState>正在载入素材…</LoadingState>}
    {listing&&!rows.length&&<EmptyState as="div" className="empty-state">
      <EmptyIcon size={36}/>
      {search.trim()?<>
        <h2>没有匹配的素材</h2>
        <p>换个关键词，或查看该分类下的所有素材。</p>
        <Button onClick={()=>setSearch('')}>清除关键词</Button>
      </>:focusAssetId?<><h2>当前分类中没有这条生成结果</h2><p>切换分类或显示全部素材。</p></>:<>
        <h2>{filter==='all'?'把故事的画面和声音带进来':`还没有${category}素材`}</h2>
        <p>{filter==='audio'?'上传配音、背景音乐或音效，在剪辑时添加到音轨。':'上传后通过核验即可用于不同场景。'}</p>
        <Button disabled={busy} onClick={()=>startUpload()}><Upload size={15}/>上传{filter==='all'?'素材':category}</Button>
      </>}
    </EmptyState>}
    {confirmation}
    <Dialog.Root open={!!preview} onOpenChange={open=>{if(!open){setPreviewId('');setAdoptError('');}}}><Dialog.Portal>
      <Dialog.Overlay className="media-overlay"/>
      <Dialog.Content className="ii-media-preview media-drawer" data-compare={comparing}
        onKeyDown={event=>{
          if(event.defaultPrevented || event.target instanceof Element && event.target.closest('audio,video,input,select,textarea,[contenteditable=true]'))return;
          if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();move(event.key==='ArrowRight'?1:-1);}
        }}
        onCloseAutoFocus={event=>{if(previewTrigger.current?.isConnected){event.preventDefault();previewTrigger.current.focus({preventScroll:true});}}}>
        <header>
          <Dialog.Title>{comparing?'对比候选':'素材预览'}</Dialog.Title>
          <Button size="sm" variant="ghost" aria-label="上一个素材" disabled={busy||position<=0} onClick={()=>move(-1)}><ChevronLeft size={16}/></Button>
          <span>{position+1} / {sequence.length}</span>
          <Button size="sm" variant="ghost" aria-label="下一个素材" disabled={busy||position>=sequence.length-1} onClick={()=>move(1)}><ChevronRight size={16}/></Button>
          <Dialog.Close asChild><Button size="sm" variant="ghost" aria-label="关闭预览"><X size={17}/></Button></Dialog.Close>
        </header>
        <Dialog.Description className="sr-only">在当前列表前后切换，关闭后返回素材库。</Dialog.Description>
        {preview&&<>
          <div key={preview.id} className="media-screen">
            {preview.type==='image'?<img src={preview.path} alt={preview.name}/>:preview.type==='video'?<video src={preview.path} controls playsInline/>:<audio src={preview.path} controls/>}
          </div>
          {comparing&&<div className="media-compare">{sequence.map(item=>
            <Button key={item.id} disabled={busy} aria-pressed={item.id===preview.id} onClick={()=>select(item)} title={item.name}><MediaThumbnail asset={item}/><span>{item.name}</span></Button>
          )}</div>}
          <div className="media-preview-info">
            <h3 aria-live="polite">{preview.name}</h3>
            <p>{categories.find(([key])=>key===preview.type)?.[1]}<Metadata asset={preview}/></p>
            {adoptError&&<Notice tone="danger">{adoptError}</Notice>}
            {comparing&&targetId&&!canAdopt&&<p role="status">请等待项目保存完成。</p>}
            {comparing&&targetId&&onReplace?
              <CandidateDestination key={`${targetId}:${preview.type}`} sceneId={targetId} name={targetName} endTime={targetTime}
                timeline={targetTimeline} asset={preview} assets={assets} disabled={busy||!canAdopt}
                onChange={()=>setAdoptError('')} onApply={change=>void adopt(preview,change)}/>:
              <>
                <p className="media-target">{target}</p>
                <Button variant="primary" disabled={busy||!canAdopt} onClick={()=>void adopt(preview)}>添加到当前场景</Button>
              </>}
          </div>
        </>}
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>
  </section>;
}

function durationLabel(seconds:number){
  const whole=Math.floor(seconds);
  return `${String(Math.floor(whole/60)).padStart(2,'0')}:${String(whole%60).padStart(2,'0')}`;
}

function Metadata({asset}:{asset:MediaAsset}){
  const meta=asset.metadata;
  return <>{meta?.duration?` · ${Number(meta.duration).toFixed(1)} 秒`:''}{meta?.width?` · ${meta.width} × ${meta.height}`:''}</>;
}

function MediaThumbnail({asset}:{asset:MediaAsset}){
  if(asset.type==='video'&&asset.status==='ready')return <VideoFrame key={asset.path} path={asset.path}/>;
  if(asset.type==='image'&&asset.status==='ready')return <img src={asset.path} alt={asset.name} loading="lazy"/>;
  const Icon=asset.type==='audio'?Music:asset.type==='video'?Film:ImageIcon;
  return <Icon size={32}/>;
}

function VideoFrame({path}:{path:string}){
  const video=useRef<HTMLVideoElement>(null);
  const [visible,setVisible]=useState(false);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(!video.current||typeof IntersectionObserver==='undefined'){setVisible(true);return;}
    const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting),{rootMargin:'120px'});
    observer.observe(video.current);
    return ()=>observer.disconnect();
  },[]);
  if(failed)return <Film size={32}/>;
  return <video ref={video} muted playsInline loop preload="metadata" aria-hidden="true" src={visible?path:undefined}
    onLoadedMetadata={e=>{if(e.currentTarget.duration>0)e.currentTarget.currentTime=Math.min(.1,e.currentTarget.duration/2);}}
    onMouseEnter={e=>{if(visible&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)void e.currentTarget.play()?.catch(()=>{});}}
    onMouseLeave={e=>e.currentTarget.pause()} onError={()=>setFailed(true)}/>;
}

function CandidateDestination({sceneId,name,endTime,timeline,asset,assets,disabled,onChange,onApply}:{
  sceneId:string; name?:string; endTime?:number; timeline?:NodeTimeline; asset:MediaAsset; assets:MediaAsset[];
  disabled:boolean; onChange:()=>void; onApply:(change?:CandidateChange)=>void;
}){
  const [selection,setSelection]=useState<{id:string;snapshot:NodeTimeline}>();
  const slots=timeline?.tracks.flatMap(track=>track.clips.filter(clip=>clip.type===asset.type))??[];
  const stale=!!selection&&JSON.stringify(selection.snapshot)!==JSON.stringify(timeline);
  const review=selection&&!stale?reviewCandidate(selection.snapshot,selection.id,asset,assets):undefined;
  return <>
    <p className="media-target">目标场景 · {name||sceneId}</p>
    <FormField>采用位置
      <Select aria-label="采用位置" value={selection?.id??''} disabled={disabled} onChange={e=>{
        onChange();
        setSelection(e.target.value&&timeline?{id:e.target.value,snapshot:structuredClone(timeline)}:undefined);
      }}>
        <option value="">添加到末尾{endTime==null?'':` · ${endTime.toFixed(2)} 秒`}</option>
        {slots.map((clip,index)=><option value={clip.id} key={clip.id}>替换片段 {index+1} · {clip.name||clip.id} · {clip.startTime.toFixed(2)} 秒</option>)}
        {selection&&!slots.some(clip=>clip.id===selection.id)&&<option value={selection.id}>原片段已移除</option>}
      </Select>
    </FormField>
    {stale?<Notice tone="warning">目标时间线已变化，请重新选择片段。</Notice>:
     selection&&review?('reason' in review?<Notice tone="warning">{review.reason}</Notice>:
       <ConfirmReplacement key={`${asset.id}:${selection.id}`} disabled={disabled} name={review.clip.name||review.clip.id}
         duration={review.clip.duration} reviews={review.reviews}
         onConfirm={()=>onApply({sceneId,clipId:selection.id,startTime:review.clip.startTime,expectedTimeline:selection.snapshot,timeline:review.timeline})}/>):
     <>
       {!slots.length&&<p className="muted">此场景还没有可替换的同类片段。</p>}
       <Button variant="primary" disabled={disabled} onClick={()=>onApply()}>添加到当前场景</Button>
     </>}
  </>;
}

function ConfirmReplacement({name,duration,reviews,disabled,onConfirm}:{
  name:string; duration:number; reviews:number; disabled:boolean; onConfirm:()=>void;
}){
  const [confirmed,setConfirmed]=useState(false);
  return <>
    <p>保留 {duration.toFixed(2)} 秒片长、裁剪、速度和时间线位置。{reviews>0&&`替换后需复核 ${reviews} 个互动的位置。`}</p>
    <FormField className="candidate-confirm">
      <Checkbox checked={confirmed} disabled={disabled} onChange={e=>setConfirmed(e.target.checked)}/>
      <span>只替换「{name}」</span>
    </FormField>
    <Button variant="primary" disabled={disabled||!confirmed} onClick={onConfirm}>采用此版本</Button>
  </>;
}
