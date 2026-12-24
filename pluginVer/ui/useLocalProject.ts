export const saved:{digest:string,importWeb?:(pkg:unknown)=>Promise<void>}={digest:""};
import {useCallback, useEffect, useRef, useState} from 'react';
import {CloudSaveController, nativeOperations} from './app/_features/project-session/cloud-save-controller';
import type {PendingSave} from './app/_features/project-session/cloud-recovery';
import {useProjectSessionStore as store} from './app/_features/project-session/store';
import {configureCloudProjectCache} from './app/_utils/localProjects';
import type {CloudProject, Envelope, Operation} from './app/infinite/model';
import {applyLocal,toProject,type LocalState,type LocalProject} from './localOps';

// Install the same graph and asset list the platform editor reads. Keep disk data separate.
function install(project: CloudProject) {
  const snapshot = {schemaVersion:1 as const, id:project.id,title:project.title,graphData:project.graph,
    assets:project.assets,metadata:{achievementSystem:project.achievements},createdAt:project.createdAt,updatedAt:project.updatedAt};
  configureCloudProjectCache(snapshot);
  store.setState({project:snapshot,projectId:project.id,title:project.title,...structuredClone(project.graph),
    assets:project.assets,dirty:false,status:'ready',savedRevision:store.getState().revision,error:null});
}

const message=(e:unknown)=>e instanceof Error ? e.message : '本地工程无法读取。';
async function request(payload?: {digest:string;project:LocalProject}) : Promise<LocalState> {
  const response=await fetch('./state',{cache:'no-store',redirect:'error',...(payload?{
    method:'POST',headers:{'Content-Type':'application/json','X-II':'1'},body:JSON.stringify(payload)
  }:{})});
  const data=await response.json();
  if(!response.ok || !data.project) {
    const issue=data.issues?.[0];
    throw new Error((data.error??'本地工程不可用')+(issue?' '+issue.path+' '+issue.message:''));
  }
  return data;
}

export function useLocalProject() {
  const [project,setProject]=useState<CloudProject|null>(null);
  const current=useRef<CloudProject|null>(null);
  // Platform group alignment and undo compare ordered revisions. A content hash
  // is suitable for disk conflict checks but cannot supply that ordering.
  const sequence=useRef(Date.now());
  const projectView=useCallback((state:LocalState)=>({...toProject(state),revision:++sequence.current}),[]);
  const disk=useRef<LocalState|null>(null);
  const [saving,setSaving]=useState(false);
  const dirty=store(s=>s.dirty);
  const [error,setError]=useState('');
  const [stale,setStale]=useState('');
  const [reloadKey,refreshUI]=useState(0);
  const history=useRef({undo:[] as LocalProject[],redo:[] as LocalProject[]});
  const busy=useRef(false), paused=useRef(false), pending=useRef<PendingSave|null>(null);
  const editing=useRef<Operation[]>([]);
  const playing=useRef(false);
  const controller=useRef<CloudSaveController|null>(null);
  const accept=useCallback((next:CloudProject,reset:boolean)=>{
    saved.digest=disk.current!.digest;
    current.current=next;
    setProject(next);
    if(reset)install(next);
    document.title=next.title+' · Infinite Interaction';
  },[]);
  if(!controller.current)controller.current=new CloudSaveController({
    base:()=>current.current,
    draft:()=>({dirty:store.getState().dirty,graph:store.getState().getGraphSnapshot()}),
    accept,markClean:()=>store.setState({dirty:false}),
    pending,paused,busy,persist:()=>true,saving:setSaving,error:setError,
    send:async(id,body)=>{
      const prev=disk.current!;
      const {action,operations,baseRevision}:Envelope=JSON.parse(body);
      if(!prev||prev.project.id!==id||current.current?.revision!==baseRevision)throw Error('工程已切换，请重新载入。');
      const stacks=history.current;
      const next=action==='edit'?applyLocal(prev.project,operations,prev.media):stacks[action].at(-1);
      if(!next)throw Error('没有可以撤销或重做的更改。');
      const saved=await request({digest:prev.digest,project:next});
      if(action==='edit')stacks.redo=[];
      else stacks[action].pop();
      const stack=action==='undo'?stacks.redo:stacks.undo;
      stack.push(prev.project);
      if(stack.length>40)stack.shift();
      disk.current=saved;
      return {...projectView(saved),canUndo:!!stacks.undo.length,canRedo:!!stacks.redo.length};
    }
  });
  const flush=useCallback(()=>controller.current!.flush(),[]);
  const run=useCallback((ops:Operation[],action:Envelope['action']='edit')=>
    paused.current ? Promise.resolve(false) : controller.current!.run(ops,action),[]);
  const retry=useCallback(()=>controller.current!.retry(),[]);
  const read=useCallback(async(force=false)=>{
    if(busy.current)return;
    const before=disk.current;
    try{
      const s=await request();
      // An in-flight read must never replace the result of a newer save.
      if(busy.current||before!==disk.current)return;
      if(!force&&before?.revision===s.revision){
        if(!pending.current&&paused.current){
          paused.current=false;
          if(store.getState().dirty)void controller.current!.flush();
        }
        setStale('');
        return;
      }
      if(!force&&before&&(store.getState().dirty||pending.current||editing.current.length||playing.current)){
        paused.current=true;
        setStale(playing.current?'工程已更新，退出试玩后载入新稿。':'磁盘已有新稿。当前修改仍保留，已暂停覆盖。');
        return;
      }
      const next=projectView(s);
      history.current={undo:[],redo:[]};
      pending.current=null;paused.current=false;editing.current=[];
      disk.current=s;setError('');setStale('');
      if(force)refreshUI(k=>k+1);
      accept(next,true);
    }catch(e){
      if(!busy.current&&before===disk.current){
        paused.current=true;
        setStale(message(e)+(before?' 当前为上次可读版本，已暂停写入。':''));
      }
    }
  },[accept,projectView]);
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>;
    const reload=()=>{if(!document.hidden)void read()};
    const beforeUnload=(e:BeforeUnloadEvent)=>{
      if(!store.getState().dirty&&!pending.current&&!busy.current&&!editing.current.length)return;
      e.preventDefault();e.returnValue='';
    };
    store.setState({saveNow:async()=>{await flush();return store.getState().project}});
    const off=store.subscribe(state=>{
      if(!state.dirty)return;
      clearTimeout(timer);
      timer=setTimeout(()=>{if(!paused.current&&!pending.current)void flush()},650);
    });
    const interval=setInterval(reload,1300);
    window.addEventListener('focus',reload);
    window.addEventListener('beforeunload',beforeUnload);
    document.addEventListener('visibilitychange',reload);
    reload();
    return ()=>{off();clearTimeout(timer);clearInterval(interval);window.removeEventListener('focus',reload);
      window.removeEventListener('beforeunload',beforeUnload);document.removeEventListener('visibilitychange',reload)};
  },[flush,read]);

  const download=useCallback(()=>{
    const saved=disk.current;
    if(!saved||!current.current)return;
    try {
      let ops:Operation[]=store.getState().dirty?nativeOperations(current.current.graph,store.getState().getGraphSnapshot()):[];
      if(!ops.length&&pending.current)ops=JSON.parse(pending.current.body).operations;
      const candidate=applyLocal(saved.project,[...ops,...editing.current],saved.media);
      const a=document.createElement('a');
      a.download='project-copy.json';
      a.href=URL.createObjectURL(new Blob([JSON.stringify(candidate,null,2)+'\n'],{type:'application/json'}));
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
    }catch(e){setError(message(e))}
  },[]);
  const trackDraft=useCallback((ops:Operation[])=>{editing.current=ops},[]);
  // A package import updates only the content-addressed catalog. Keep the
  // editor mounted, including any pending scene-mode switch and clip selection.
  const importWeb=useCallback(async(pkg:unknown)=>{
    if(!await flush()||!disk.current||paused.current||pending.current||busy.current)
      throw Error('请先保存工程，再导入玩法包。');
    busy.current=true;setSaving(true);
    try {
      const prev=disk.current;
      const res=await fetch('./components',{method:'POST',redirect:'error',
        headers:{'X-II':'1','X-Digest':prev.digest,'Content-Type':'application/json'},body:JSON.stringify(pkg)});
      const next=await res.json();
      if(!res.ok)throw Error(next.error||'导入失败，请先重新读取工程。');
      if(prev.digest===next.digest)return;
      if(prev!==disk.current || prev.project.id!==next.project.id)throw Error('当前工程已变化，请重新载入。');
      // A later undo must not remove an unrelated catalog entry.
      const stacks=history.current;
      for(const doc of [...stacks.undo,...stacks.redo]) Object.assign(doc,{packages:next.project.packages});
      disk.current=next;
      accept({...projectView(next),canUndo:!!stacks.undo.length,canRedo:!!stacks.redo.length},false);
    }finally{
      busy.current=false;setSaving(false);
      if(store.getState().dirty)void flush();
    }
  },[flush,accept,projectView]);
  useEffect(()=>{
    saved.importWeb=importWeb;
    return ()=>{if(saved.importWeb===importWeb)delete saved.importWeb};
  },[importWeb]);
  const importSvg=async(file:File)=>{
    if(file.size>2097152||!await flush()||!disk.current||busy.current)throw Error('请先保存工程，并选择不超过 2 MiB 的 SVG。');
    busy.current=true;
    try{
      const res=await fetch('./svg',{method:'POST',headers:{'X-II':'1','Content-Type':'application/json'},body:JSON.stringify({digest:disk.current.digest,svg:await file.text(),name:file.name})});
      const data=await res.json();
      if(!res.ok)throw Error(data.error);
      const next=projectView(data);
      history.current={undo:[],redo:[]};
      disk.current=data;
      accept(next,true);
      return next.assets[next.assets.length-1];
    }finally{busy.current=false}
  };
  return {project,current,run,importSvg,flush,retry,read,download,saving,dirty,error,setError,stale,playing,
    pending:!!pending.current,trackDraft,reloadKey,issues:disk.current?.issues??[]};
}
