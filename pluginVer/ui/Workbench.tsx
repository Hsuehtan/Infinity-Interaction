import CheckpointSettings from './app/infinite/CheckpointSettings';
// Local shell adapted from InfiniteInteraction/app/infinite/Workbench.tsx.
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {Viewport} from '@xyflow/react';
import {AlertCircle} from 'lucide-react';
import {Button} from './app/_components/ui/button';
import {PageHeader} from './app/_components/ui/surface';
import {useConfirmation} from './app/_components/ui/confirmation';
import {useEditorStore} from './app/_store/useEditorStore';
import {useEditorSession} from './app/_features/editor-session/store';
import {createMediaClipFromTimelineAsset, ensureNodeTimeline, insertTimelineClip} from './app/_features/node-timeline';
import WorkspaceFrame from './app/infinite/WorkspaceFrame';
import PlayCheck from './app/infinite/PlayCheck';
import MediaLibrary from './app/infinite/MediaLibrary';
import SceneDialog from './app/infinite/SceneDialog';
import ProjectSettings from './app/infinite/ProjectSettings';
import StoryCanvas from './app/infinite/StoryCanvas';

import {nodeTitle,type CloudProject} from './app/infinite/model';
import {readView,shortCodes,viewKey} from './app/infinite/story-layout';
import type {View} from './app/infinite/navigation';
import Studio from './Studio';
import {useLocalPreview} from './Player';
import {useLocalProject} from './useLocalProject';

import References, {localLibrary as library} from './References';
import AchievementsPage from './app/infinite/achievements/AchievementsPage';

const viewerId='local'+location.pathname;
const currentView=()=>['project','studio','assets','play','references','achievements'].includes(location.hash.slice(1))?location.hash.slice(1) as View:'story';
type Guard=(()=>Promise<boolean>)|null;
export default function Workbench(){
  const local=useLocalProject();
  if(!local.project)return <main className="boot-state ii-ui" role="status">{local.stale||'正在打开本地工程…'}</main>;
  return <ProjectWorkspace key={local.project.id+':'+local.reloadKey} project={local.project} local={local}/>;
}

function ProjectWorkspace({project,local}:{project:CloudProject;local:ReturnType<typeof useLocalProject>}){
  const {current:projectRef,saving,dirty,run,flush,pending,stale,error,setError,trackDraft}=local;
  const [referenceFocus,setReferenceFocus]=useState<string>();
  const [view,setView]=useState<View>(currentView);
  const [viewport,setViewport]=useState<Viewport>();
  const [revealId,setRevealId]=useState<string>();
  const [canvasSelection,setCanvasSelection]=useState<string[]>([]);
  const [menuOutputId,setMenuOutputId]=useState<string|null>(null);
  const [menuId,setMenuId]=useState<string|null>(null);
  const [settingsDirty,setSettingsDirty]=useState(false);
  const guard=useRef<Guard>(null);
  const registerGuard=useCallback((fn:Guard)=>{guard.current=fn},[]);
  const selectOnCanvas=useCallback((ids:string[])=>{
    setCanvasSelection(ids);
    if(ids.length===1 && projectRef.current?.graph.nodes.some(n=>n.id===ids[0])){
      useEditorStore.getState().setSelectedNodeId(ids[0]);
    }
  },[setCanvasSelection]);
  const menuNode = project?.graph.nodes.find(n => n.id === menuId);
  const selectedId = useEditorStore(s => s.selectedNodeId);
  useEffect(() => {
    if (!project) return;
    const availableIds = project.graph.nodes.map(node => node.id);
    const session = useEditorSession.getState();
    const nextSelection = selectedId && availableIds.includes(selectedId) ? selectedId : session.selectedScene(project.id, availableIds);
    if (selectedId !== nextSelection) {
      useEditorStore.getState().setSelectedNodeId(nextSelection);
      setCanvasSelection(nextSelection ? [nextSelection] : []);
    }
    if (session.selectedSceneIds[project.id] !== nextSelection) session.rememberSelectedScene(project.id, nextSelection);
  }, [project, selectedId]);
  const scene=project.graph.nodes.find(n=>n.id===selectedId);
  const assets=useMemo(()=>library(project),[project]);
  const codes=useMemo(()=>shortCodes(project.graph.nodes,readView(viewKey(project.id,viewerId),project.graph).order),[project,view]);
  const navigate=useCallback(async(next:View,id?:string,back=false)=>{
    if(guard.current&&!await guard.current()||!await flush())return false;
    if(id){
      if(!projectRef.current?.graph.nodes.some(n=>n.id===id))return false;
      selectOnCanvas([id]);
    }
    setRevealId(next==='story'?id:undefined);
    setView(next);
    if(!back&&currentView()!==next)history.pushState({sceneId:id},'', '#'+next);
    return true;
  },[flush,projectRef,selectOnCanvas]);
  const openScene=useCallback((id:string)=>{void navigate('studio',id)},[navigate]);
  const closeMenu=useCallback(()=>{setMenuId(null);setMenuOutputId(null)},[]);
  useEffect(()=>{
    const pop=async(e:PopStateEvent)=>{
      if(local.playing.current||!await navigate(currentView(),e.state?.sceneId,true))history.pushState(null,'','#'+view);
    };
    window.addEventListener('popstate',pop);
    return ()=>window.removeEventListener('popstate',pop);
  },[navigate,view,local.playing]);
  useEffect(() => {
    const open = (event: Event) => openScene((event as CustomEvent<string>).detail);
    const menu = (event: Event) => { setMenuOutputId(null); setMenuId((event as CustomEvent<string>).detail); };
    const output = (event: Event) => { const data=(event as CustomEvent<{nodeId:string;outputId:string}>).detail; setMenuId(data.nodeId); setMenuOutputId(data.outputId); };
    window.addEventListener('interaction:open-scene', open); window.addEventListener('interaction:scene-menu', menu); window.addEventListener('interaction:output-menu', output);
    return () => { window.removeEventListener('interaction:open-scene', open); window.removeEventListener('interaction:scene-menu', menu); window.removeEventListener('interaction:output-menu', output); };
  }, [openScene]);
  const locate=async({nodeId,clipId,code,referenceId}:{referenceId?:string;nodeId?:string;clipId?:string;code?:string})=>{
    if(referenceId){setReferenceFocus(referenceId);return void await navigate('references');}
    const node=project.graph.nodes.find(n=>n.id===nodeId);
    if(!node){setError('找不到该场景，请刷新后重试。');return;}
    const clip=node.data.timeline?.tracks.flatMap(track=>track.clips).find(c=>c.id===clipId);
    if(clip)useEditorSession.getState().remember(project.id,node.id,{selectedClipId:clip.id,playhead:clip.startTime});
    if(clip||code==='EMPTY_SCENE')openScene(node.id);
    else if(await navigate('story',node.id))setMenuId(node.id);
  };
  const {startPreview,player,playing}=useLocalPreview({project,current:projectRef,codes,flush,
    onBlocked:()=>void navigate('play'),
    onEdit:(nodeId,clipId)=>clipId?void locate({nodeId,clipId}):openScene(nodeId)});
  local.playing.current=playing;
  useEffect(() => {
    const historyKey = (event: KeyboardEvent) => {
      if (playing || document.querySelector('[role="dialog"],dialog[open]') || !project || view === 'studio' || event.defaultPrevented || event.repeat || event.altKey || !(event.metaKey || event.ctrlKey)) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input,textarea,select,[contenteditable="true"],[role="textbox"]')) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      const redo = key === 'y' || event.shiftKey;
      if (!saving && (redo ? project.canRedo && !dirty : project.canUndo || dirty)) void run([], redo ? 'redo' : 'undo');
    };
    window.addEventListener('keydown', historyKey);
    return () => window.removeEventListener('keydown', historyKey);
  }, [playing, project, view, saving, dirty, run]);
  const onHistory=(action:'undo'|'redo')=>void run([],action);
  const {confirm,confirmation}=useConfirmation(project.id);
  const reload=async()=>{
    if(await confirm({title:'重新载入磁盘文件？',description:'未保存的修改将丢失。需要保留时，请先导出恢复副本。',confirmLabel:'放弃修改并载入',destructive:true}))await local.read(true);
  };
  const recovery=(stale||error)?<div role="alert" className="error-banner ii-ui" data-ui-scope>
    <AlertCircle size={18}/><span>{stale||error}</span>
    {(dirty||pending||stale)&&<><Button onClick={local.download}>导出恢复副本</Button>
      {!stale&&<Button disabled={saving} onClick={()=>void local.retry()}>重试保存</Button>}
      <Button disabled={saving} onClick={reload}>重新载入</Button></>}
    {!stale&&!dirty&&!pending&&<Button onClick={()=>setError('')}>关闭</Button>}
  </div>:null;

  return <>
    <WorkspaceFrame viewerId={viewerId} project={project} view={view} canEditScene={!!scene}
      saving={saving} dirty={dirty||pending} failed={!!(pending||stale||(dirty&&error))} paused={!!stale}
      settingsDirty={settingsDirty} onHome={()=>void navigate('project')} onNavigate={id=>{setReferenceFocus(undefined);void navigate(id)}} onHistory={onHistory}>
      {!menuNode&&recovery}
        {view === 'story' && <StoryCanvas revealId={revealId} key={project.id} viewerId={viewerId} project={project} disabled={saving||!!stale||pending} onCommand={run} selectedIds={canvasSelection} onSelected={selectOnCanvas} onAssets={() => void navigate('assets')} onOpen={openScene} viewport={viewport} onViewport={setViewport} />}
      {view==='references'&&<References focusId={referenceFocus} project={project} saving={saving} run={run} trackDraft={trackDraft}/>}
      {view==='achievements'&&<AchievementsPage onImportSvg={local.importSvg} project={project} onRun={run} registerLeaveGuard={registerGuard} onLocate={(nodeId,clipId)=>void locate({nodeId,clipId})}/>}
      {view==='studio'&&<Studio onOpenAchievements={()=>void navigate('achievements')} onGameplayChange={run} project={project} codes={codes} dirty={dirty} saving={saving} onHistory={onHistory}
        onBack={()=>void navigate('story')} onAssets={()=>void navigate('assets')} onPreview={startPreview}/>}
      {view==='project'&&<section className="page-content project-overview">
        <PageHeader><div><p className="eyebrow">项目概况</p><h1>{project.title}</h1></div></PageHeader>
        <div className="stats"><div><strong>{project.graph.nodes.length}</strong><span>场景</span></div>
          <div><strong>{project.assets.length}</strong><span>素材</span></div>
          <div><strong>{project.graph.edges.length}</strong><span>故事连线</span></div></div>
        <ProjectSettings hasPendingSave={pending||!!stale} registerLeaveGuard={registerGuard} onDirtyChange={setSettingsDirty}
          trackDraft={trackDraft} project={project} saving={saving} onRun={run}/>
        <CheckpointSettings project={project} saving={saving} onRun={run}/>
      </section>}
        {view === 'play' && <PlayCheck project={project} current={scene} codes={codes}
          busy={saving||dirty||pending} onStart={startPreview} onLocate={locate}
          onStory={()=>void navigate('story')} onCreateStart={async()=>{
            const id=crypto.randomUUID();
            if(projectRef.current?.id!==project.id||projectRef.current.graph.nodes.length)return;
            const saved=await run([{type:'scene.create',id,kind:'start',title:'开始',position:{x:0,y:0}}]);
            if(saved)await navigate('story',id);
          }}/>}
        {view === 'assets' && <MediaLibrary key={project.id} assets={assets} targetName={scene?nodeTitle(scene):undefined}
          targetTime={Math.max(0,...(scene?.data.timeline?.tracks??[]).flatMap(track=>track.clips.map(c=>c.startTime+c.duration)))}
          onLocate={locate} targetId={scene?.id} targetTimeline={scene?.data.timeline}
          onReplace={async({sceneId,clipId,startTime,expectedTimeline,timeline})=>{
            const current=projectRef.current;
            const target=current?.graph.nodes.find(n=>n.id===sceneId);
            if(!current||current.id!==project.id||selectedId!==sceneId||!target||
              JSON.stringify(target.data.timeline)!==JSON.stringify(expectedTimeline)){
              throw new Error('目标场景已变化，请重新选择片段。');
            }
            const applied=await run([{type:'timeline.replace',id:sceneId,timeline:timeline as unknown as Record<string,unknown>}]);
            if(!applied)throw new Error('替换未完成，请检查保存状态后重试。');
            if(projectRef.current?.id===current.id){
              useEditorSession.getState().remember(current.id,sceneId,{selectedClipId:clipId,playhead:startTime});
              openScene(sceneId);
            }
          }}
          canAdopt={!!selectedId && !saving && !dirty && !pending} onAdopt={async asset => {
          const base = projectRef.current; const scene = base?.graph.nodes.find(n => n.id === selectedId);
          if (!base || base.id!==project.id || !scene || asset.type === 'text') throw new Error('请先选择要采用素材的场景。');
          const timeline = ensureNodeTimeline(scene.data.timeline);
          const clip = createMediaClipFromTimelineAsset({ type: asset.type, src: asset.path, name: asset.name, assetId: asset.id, startTime: Math.max(0, ...timeline.tracks.flatMap(t => t.clips.map(c => c.startTime + c.duration))), metadata: asset.metadata });
          if (!timeline.tracks.some(t => t.clips.length)) timeline.duration = clip.duration;
          const applied = await run([{ type: 'timeline.replace', id: scene.id, timeline: insertTimelineClip({ timeline, clip }) as unknown as Record<string,unknown> }]);
          if(!applied)throw new Error('素材未添加，请检查保存状态后重试。');
          if (projectRef.current?.id===base.id) {
            useEditorSession.getState().remember(base.id,scene.id,{selectedClipId:clip.id,playhead:clip.startTime});
            openScene(scene.id);
          }
        }} />}
    </WorkspaceFrame>
    {menuNode&&<SceneDialog registerLeaveGuard={registerGuard} viewerId={viewerId} key={menuNode.id} project={project}
      node={menuNode} outputId={menuOutputId} saving={saving} onRun={run} onClose={closeMenu} trackDraft={trackDraft} recovery={recovery} paused={pending||!!stale}/>}
    {confirmation}
    {player}
  </>;
}
