'use client';
import { Notice } from '@/app/_components/ui/surface';
import { FormField, PageHeader, Toolbar, EmptyState, Card, LoadingState } from '@/app/_components/ui/surface';
import { useConfirmation } from '@/app/_components/ui/confirmation';
import { Input } from '@/app/_components/ui/input';
import { Button } from '@/app/_components/ui/button';

import AchievementsPage from './achievements/AchievementsPage';
import {requestClipFrame} from './frame-extraction-client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Film, FolderOpen, GitBranch, WandSparkles, Library, BookOpen, Play, Upload, Settings2, PanelLeftClose, PanelLeftOpen, LogOut, ArrowLeft, Undo2, Redo2, Trophy, Check, AlertCircle, Plus, X } from 'lucide-react';
import type { Viewport } from '@xyflow/react';
import * as Dialog from '@/app/_components/ui/dialog';
import { validateProject } from '../../shared/validate-project';
import {validVideoReferenceImage} from '../../shared/video-reference-policy';
import type { CloudProject, Operation, Reference, ReferenceEditorInput } from './model';
import { nodeTitle } from './model';
import { api } from './client';
import { clearRecovery, exportRecovery, listRecovery, readRecovery, recoveryTabId, writeRecovery, type RecoveryCopy, type PendingSave } from '../_features/project-session/cloud-recovery';
import { CloudSaveController } from '../_features/project-session/cloud-save-controller';
import { useProjectSessionStore } from '../_features/project-session/store';
import { useEditorStore } from '../_store/useEditorStore';
import { useEditorSession } from '../_features/editor-session/store';
import { usePlayerStore } from '../_store/usePlayerStore';
import { useRuntimeSessionStore } from '../_features/runtime-session/store';
import MediaLibrary from './MediaLibrary';
import type {MediaListing} from './media-client';
import RecoveryDialog from './RecoveryDialog';
import SceneDialog from './SceneDialog';
import ModelConnectionsPage from './GenericModelsPage';
import PublishPage from './PublishPage';
import ProjectSettings from './ProjectSettings';
import CheckpointSettings,{CheckpointEditorContext} from './CheckpointSettings';
import {RememberPlayer} from '../_features/playback-save/PlayerProgress';
import type {SaveContext} from '../_features/playback-save/slot';
import {compileRuntimeGraph} from '../_utils/graphRuntime';
import ReferenceDialog from './ReferenceDialog';
import { NavigationCancelled, WorkspaceNavigator, homeRoute, proposalReviewHref, proposalReviewId, readWorkspaceRoute, resolveWorkspaceRoute, workspaceHref, type WorkspaceRoute, type View } from './navigation';
import { createMediaClipFromTimelineAsset, ensureNodeTimeline, insertTimelineClip } from '../_features/node-timeline';
import type { OpenFMVAsset } from '../_types';
import type { OpenFMVProject } from '../_types';
import { configureCloudProjectCache } from '../_utils/localProjects';
import ImportProjectDialog from './ImportProjectDialog';
import ConversationPanel from './ConversationPanel';
import ExternalAgentDialog from './ExternalAgentDialog';
import {isPlayableSceneNode} from './scene-node-policy';
const StoryCanvas = dynamic(() => import('./StoryCanvas'), { ssr: false });
const Timeline = dynamic(() => import('../_features/node-timeline/components/NodeTimelineEditor'), { ssr: false, loading: () => <p>正在载入剪辑器…</p> });
const Player = dynamic(() => import('../_components/player/PlayerOverlay'), { ssr: false });
type Actor = { id: string; username: string; modelConfigurationEnabled: boolean; modelSource: 'personal' | 'builtin' };
const nav = [{ id: 'project', label: '项目', icon: FolderOpen }, { id: 'story', label: '故事', icon: GitBranch }, { id: 'workshop', label: 'AI 工坊', icon: WandSparkles }, { id: 'assets', label: '素材', icon: Library }, { id: 'references', label: '设定', icon: BookOpen }, { id: 'achievements', label: '成就', icon: Trophy }, { id: 'play', label: '试玩', icon: Play }, { id: 'publish', label: '发布', icon: Upload }, { id: 'models', label: '模型 API', icon: Settings2 }] as const;
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
function snapshot(project: CloudProject): OpenFMVProject { return { schemaVersion: 1, id: project.id, title: project.title, graphData: project.graph, assets: project.assets, metadata: {achievementSystem:project.achievements}, createdAt: project.createdAt, updatedAt: project.updatedAt }; }
function install(project: CloudProject) {
  configureCloudProjectCache(snapshot(project));
  const state = useProjectSessionStore.getState();
  useProjectSessionStore.setState({ project: snapshot(project), projectId: project.id, title: project.title, nodes: clone(project.graph.nodes), edges: clone(project.graph.edges), assets: project.assets, dirty: false, status: 'ready', revision: state.revision, savedRevision: state.revision, error: null });
}
export default function Workbench() {
  const [actor, setActor] = useState<Actor | null>(null), [booting, setBooting] = useState(true);
  const [sessionExpired,setSessionExpired]=useState(false);
  const [projects, setProjects] = useState<CloudProject[]>([]), [project, setProject] = useState<CloudProject | null>(null);
  const projectRef = useRef<CloudProject | null>(null), busyRef = useRef(false);
  const actorRef = useRef<Actor | null>(null), tabRef = useRef(''), recoveryPaused = useRef(false);
  const [recoveryExport, setRecoveryExport] = useState<string | null>(null);
  const [recoveryCopies, setRecoveryCopies] = useState<RecoveryCopy[]>([]);
  const [view, setView] = useState<View>('story'), [collapsed, setCollapsed] = useState(false);
  const [jobFocus,setJobFocus]=useState<{id:string;projectId:string;nonce:number}|null>(null);
  const {confirm,confirmation}=useConfirmation(`${project?.id}:${view}`);
  const [workshopTab,setWorkshopTab] = useState<'generate'|'history'>('generate');
  const [assetFocusId,setAssetFocusId] = useState<string|null>(null);
  const routeRef = useRef<WorkspaceRoute>(homeRoute);
  const navigationRef = useRef<WorkspaceNavigator | null>(null);
  const [error, setError] = useState(''), [saving, setSaving] = useState(false), [dirty, setDirty] = useState(false);
  const [reloadOpen,setReloadOpen]=useState(false),[reloadBusy,setReloadBusy]=useState(false),[reloadError,setReloadError]=useState('');
  const reloadTrigger=useRef<HTMLElement|null>(null);
  const [createOpen, setCreateOpen] = useState(false), [importOpen,setImportOpen]=useState(false), [menuId, setMenuId] = useState<string | null>(null), [refEditing, setRefEditing] = useState<ReferenceEditorInput | null>(null);
  const [agentOpen,setAgentOpen]=useState(false),[proposalId,setProposalId]=useState<string|null>(null);
  const [fromGeneratedImage,setFromGeneratedImage]=useState(false);
  const [referenceCategory, setReferenceCategory] = useState<Reference['category']>('person');
  const [savePreview,setSavePreview]=useState<SaveContext|null>(null);
  const [previewEntry,setPreviewEntry] = useState<string | null>(null);
  const [viewport, setViewport] = useState<Viewport>();
  const [canvasSelection,setCanvasSelection] = useState<string[]>([]), [menuOutputId,setMenuOutputId] = useState<string | null>(null);
  const modelEditing=useRef(false);
  const modelEditingChanged=useCallback((value:boolean)=>{modelEditing.current=value;},[]);
  const pending = useRef<PendingSave | null>(null);
  const nativeSave = useRef<() => Promise<void>>(async () => {});
  useEffect(()=>{
    for(const [storage,prefix] of [[sessionStorage,'ii:conversation:v1:'],[localStorage,'ii:form-draft:v1:']] as const){
      try{const keys=Array.from({length:storage.length},(_,index)=>storage.key(index)).filter((key):key is string=>!!key&&key.startsWith(prefix));for(const key of keys)storage.removeItem(key);}catch{/* Obsolete drafts are ignored when browser storage is unavailable. */}
    }
  },[]);
  const persistRecovery = useCallback(() => {
    const base = projectRef.current, owner = actorRef.current;
    if (!base || !owner) return true;
    try {
      if (!tabRef.current) tabRef.current = recoveryTabId();
      const state = useProjectSessionStore.getState();
      if (!state.dirty && !pending.current) clearRecovery(localStorage, owner.id, base.id, tabRef.current);
      else writeRecovery(localStorage, { version: 1, ownerId: owner.id, tabId: tabRef.current, updatedAt: new Date().toISOString(), base, graph: state.dirty ? state.getGraphSnapshot() : null, pending: pending.current });
      return true;
    } catch {
      setError('无法写入本地恢复副本，已暂停提交。请释放浏览器存储空间，或导出恢复数据后重试。');
      return false;
    }
  }, [setError]);
  const restoreCopy = useCallback((copy: RecoveryCopy, assets: OpenFMVAsset[]) => {
    const restored = { ...copy.base, assets };
    recoveryPaused.current = true; pending.current = copy.pending;
    projectRef.current = restored; setProject(restored); install(restored);
    if (copy.graph) useProjectSessionStore.setState({ nodes: clone(copy.graph.nodes), edges: clone(copy.graph.edges), dirty: true });
    setDirty(!!copy.graph); setRecoveryCopies([]); persistRecovery();
    setError('已恢复未完成的修改。请重试保存或导出恢复数据；如其他页面已更新项目，保存会提示版本冲突。');
  }, [persistRecovery,setDirty,setRecoveryCopies,setError]);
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
  const selectProject = useCallback((next: CloudProject, reset = true) => {
    projectRef.current = next; setProject(next); install(next); setDirty(false);
    if (reset) { const selectedScene = useEditorSession.getState().selectedScene(next.id, next.graph.nodes.map(node => node.id)); pending.current = null; recoveryPaused.current = false; setRecoveryCopies([]); setView('story'); setViewport(undefined); setCanvasSelection(selectedScene ? [selectedScene] : []); useEditorStore.getState().setSelectedNodeId(selectedScene); }
    if (reset && actorRef.current) {
      try {
        if (!tabRef.current) tabRef.current = recoveryTabId();
        const copy = readRecovery(localStorage, actorRef.current.id, next.id, tabRef.current);
        if (copy) restoreCopy(copy, next.assets);
        else setRecoveryCopies(listRecovery(localStorage, actorRef.current.id, next.id));
      } catch { recoveryPaused.current = true; setError('本地恢复副本无法读取，原始数据已保留。请导出恢复数据后再重新载入。'); }
    }
  }, [restoreCopy,setDirty,setRecoveryCopies,setView,setViewport,setCanvasSelection,setError]);
  const refreshList = useCallback(async () => setProjects(await api<CloudProject[]>('/api/projects')), []);
  useEffect(()=>{const expired=()=>{if(actorRef.current){persistRecovery();setSessionExpired(true);setError('登录已过期。当前页面和本机恢复副本均保留，请使用同一账号重新登录。');}};window.addEventListener('interaction:auth-required',expired);return()=>window.removeEventListener('interaction:auth-required',expired);},[persistRecovery]);
  useEffect(() => { void (async () => {
    const initialHref=window.location.href,reviewId=proposalReviewId(initialHref);
    if(reviewId){setProposalId(reviewId);setAgentOpen(true);}
    try {
      const user = await api<Actor>('/api/auth'); actorRef.current = user; setActor(user); await refreshList();
      await navigationRef.current!.go(readWorkspaceRoute(initialHref),'replace');
      if(reviewId)window.history.replaceState(null,'',proposalReviewHref(window.location.href,reviewId));
    } catch (e) { if (!(e instanceof Error) || !('status' in e) || e.status !== 401) setError(e instanceof Error ? e.message : '载入失败。'); }
    finally { setBooting(false); }
  })(); }, [refreshList]);
  const updateAssets = useCallback((assets: OpenFMVAsset[]) => {
    const base = projectRef.current;
    if (!base || JSON.stringify(base.assets) === JSON.stringify(assets)) return;
    const next = { ...base, assets };
    projectRef.current = next; setProject(next); configureCloudProjectCache(snapshot(next));
    useProjectSessionStore.setState({ assets, project: snapshot(next) });
  }, []);
  useEffect(() => {
    const update = (event: Event) => { const data = (event as CustomEvent<{ projectId:string; assets:OpenFMVAsset[] }>).detail; if (data.projectId === projectRef.current?.id) updateAssets(data.assets); };
    window.addEventListener('interaction:assets-ready',update);
    return () => window.removeEventListener('interaction:assets-ready',update);
  },[updateAssets]);
  const openScene = useCallback((id: string) => { void navigationRef.current!.go({projectId:projectRef.current?.id ?? null,view:'studio',sceneId:id}); }, []);
  useEffect(() => {
    const open = (event: Event) => openScene((event as CustomEvent<string>).detail);
    const menu = (event: Event) => { setMenuOutputId(null); setMenuId((event as CustomEvent<string>).detail); };
    const output = (event: Event) => { const data=(event as CustomEvent<{nodeId:string;outputId:string}>).detail; setMenuId(data.nodeId); setMenuOutputId(data.outputId); };
    window.addEventListener('interaction:open-scene', open); window.addEventListener('interaction:scene-menu', menu); window.addEventListener('interaction:output-menu', output);
    return () => { window.removeEventListener('interaction:open-scene', open); window.removeEventListener('interaction:scene-menu', menu); window.removeEventListener('interaction:output-menu', output); };
  }, [openScene]);
  const achievementLeaveGuard=useRef<(()=>Promise<boolean>)|null>(null);
  const registerAchievementGuard=useCallback((guard:(()=>Promise<boolean>)|null)=>{achievementLeaveGuard.current=guard;},[]);
  const controllerRef = useRef<CloudSaveController | null>(null);
  if (!controllerRef.current) controllerRef.current = new CloudSaveController({
    base: () => projectRef.current,
    draft: () => { const state = useProjectSessionStore.getState(); return { dirty: state.dirty, graph: state.getGraphSnapshot() }; },
    accept: (next, installGraph) => {
      projectRef.current = next; setProject(next); configureCloudProjectCache(snapshot(next));
      if (installGraph) { install(next); setDirty(false); }
    },
    markClean: () => { useProjectSessionStore.setState({ dirty: false }); setDirty(false); },
    pending, paused: recoveryPaused, busy: busyRef, persist: persistRecovery,
    saving: setSaving, error: setError,
    send: (id, body) => api<CloudProject>(`/api/projects/${id}/commands`, { method: 'POST', body }),
  });
  const navigationPorts = useRef({selectProject});
  navigationPorts.current = {selectProject};
  if (!navigationRef.current) navigationRef.current = new WorkspaceNavigator({
    flush: async () => {if(achievementLeaveGuard.current&&!await achievementLeaveGuard.current())throw new NavigationCancelled();if(modelEditing.current)throw new Error('请先保存或关闭模型配置弹窗，再切换页面。');return controllerRef.current!.flush();},
    currentProject: () => projectRef.current,
    load: id => api<CloudProject>(`/api/projects/${encodeURIComponent(id)}`),
    resolve: (route,next) => resolveWorkspaceRoute(route,next,actorRef.current?.modelConfigurationEnabled ?? false,next?.id===projectRef.current?.id ? useEditorStore.getState().selectedNodeId : next ? useEditorSession.getState().selectedScene(next.id,next.graph.nodes.map(node=>node.id)) : null),
    restoreUrl: () => window.history.replaceState(null,'',workspaceHref(routeRef.current)),
    error: setError,
    commit: (route,next,mode) => {
      const changedProject = next !== null && next.id !== projectRef.current?.id;
      if (next && changedProject) navigationPorts.current.selectProject(next);
      if (!next) {projectRef.current=null;setProject(null);setRecoveryCopies([]);setViewport(undefined);setCanvasSelection([]);useEditorStore.getState().setSelectedNodeId(null);}
      else if (route.sceneId) {useEditorStore.getState().setSelectedNodeId(route.sceneId);if(route.view==='studio'||changedProject)setCanvasSelection([route.sceneId]);}
      setMenuId(null);setMenuOutputId(null);setRefEditing(null);setCreateOpen(false);
      setView(route.view);setWorkshopTab(route.workshopTab ?? 'generate');
      setJobFocus(previous=>route.projectId&&route.jobId?{id:route.jobId,projectId:route.projectId,nonce:(previous?.nonce??0)+1}:null);
      if(route.view==='play')setPreviewEntry(null);
      routeRef.current=route;
      const href=workspaceHref(route);
      if(mode==='replace')window.history.replaceState(null,'',href);
      else if(window.location.pathname+window.location.search+window.location.hash!==href)window.history.pushState(null,'',href);
    },
  });
  useEffect(()=>{
    const follow=()=>{if(actorRef.current)void navigationRef.current!.go(readWorkspaceRoute(window.location.href),'replace');};
    window.addEventListener('popstate',follow);window.addEventListener('hashchange',follow);
    return()=>{window.removeEventListener('popstate',follow);window.removeEventListener('hashchange',follow);};
  },[]);
  const run = useCallback((operations: Operation[], action: 'edit' | 'undo' | 'redo' = 'edit') => controllerRef.current!.run(operations, action), []);
  nativeSave.current = async () => { await controllerRef.current!.flush(); };
  useEffect(() => {
    const historyKey = (event: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]') || !project || view === 'studio' || event.defaultPrevented || event.repeat || event.altKey || !(event.metaKey || event.ctrlKey)) return;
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
  }, [project, view, saving, dirty, run]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const unsubscribe = useProjectSessionStore.subscribe(state => {
      if (!state.dirty) return; setDirty(true); persistRecovery(); clearTimeout(timer);
      timer = setTimeout(() => { void nativeSave.current(); }, 650);
    });
    const interval = setInterval(() => { if (!pending.current && useProjectSessionStore.getState().dirty) void nativeSave.current(); }, 1600);
    const beforeUnload = (e: BeforeUnloadEvent) => { if (useProjectSessionStore.getState().dirty || pending.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', beforeUnload);
    useProjectSessionStore.setState({ saveNow: async () => { await nativeSave.current(); return useProjectSessionStore.getState().project; } });
    return () => { unsubscribe(); clearTimeout(timer); clearInterval(interval); window.removeEventListener('beforeunload', beforeUnload); };
  }, [persistRecovery]);
  const recover = () => {
    let storedCopies: Record<string,string> = {};
    try { if (actorRef.current && projectRef.current) storedCopies = exportRecovery(localStorage,actorRef.current.id,projectRef.current.id); } catch { /* In-memory recovery remains downloadable. */ }
    const data = { storedCopies, recoveryCopies, serverProject: projectRef.current, localGraph: useProjectSessionStore.getState().getGraphSnapshot(), pending: pending.current };
    setRecoveryExport(JSON.stringify(data, null, 2));
  };
  const retry = () => controllerRef.current!.retry();
  const reloadLatest=async()=>{
    const current=projectRef.current;if(!current||reloadBusy)return;
    setReloadBusy(true);setReloadError('');
    try{
      const latest=await api<CloudProject>(`/api/projects/${current.id}`);
      if(projectRef.current?.id!==current.id)return;
      pending.current=null;recoveryPaused.current=false;selectProject(latest,false);persistRecovery();setError('');setReloadOpen(false);
    }catch(e){setReloadError(e instanceof Error?e.message:'重新载入失败，当前页面与恢复副本已保留。');}
    finally{setReloadBusy(false);}
  };
  useEffect(()=>{if(reloadOpen||!reloadTrigger.current)return;const target=reloadTrigger.current.isConnected?reloadTrigger.current:document.querySelector<HTMLElement>('.project-nav .nav-item.active');target?.focus();reloadTrigger.current=null;},[reloadOpen]);
  const navigate = (next: View) => navigationRef.current!.go({projectId:projectRef.current?.id ?? null,view:next,...(next==='workshop'?{}:{sceneId:useEditorStore.getState().selectedNodeId ?? undefined})});
  const goHome = async () => {if(await navigationRef.current!.go(homeRoute)) await refreshList();};
  const startPreview = useCallback(async (entryNodeId?:string|null, clipId?:string) => {
    await nativeSave.current();
    if (busyRef.current || recoveryPaused.current || pending.current || useProjectSessionStore.getState().dirty) {
      setError('请先完成当前修改的保存，再开始试玩。');
      return;
    }
    const base=projectRef.current; if(!base) return;
    const graph=useProjectSessionStore.getState().getGraphSnapshot();
    setPreviewEntry(entryNodeId??null);
    if(validateProject(graph,base.assets,entryNodeId,base.achievements).some(i=>i.severity==='error')) { await navigationRef.current!.go({projectId:base.id,view:'play',sceneId:entryNodeId??undefined});setPreviewEntry(entryNodeId??null);return; }
    const clip=graph.nodes.find(n=>n.id===entryNodeId)?.data.timeline?.tracks.flatMap(t=>t.clips).find(c=>c.id===clipId);
    const achievementSystem=base.achievements||graph.nodes.some(n=>n.data.timeline?.tracks.some(t=>t.clips.some(c=>c.type==='button'&&c.activity)))?{...(base.achievements??{version:1 as const,definitions:[],components:[]}),assetUrls:Object.fromEntries(base.assets.map(a=>[a.id,`/api/projects/${base.id}/assets/${a.id}/content`]))}:undefined;
    if(!entryNodeId&&!clip&&base.checkpoints?.enabled&&actorRef.current){
      setSavePreview({scope:{environment:'preview',player:actorRef.current.id,workId:base.id,versionId:String(base.revision)},
        program:compileRuntimeGraph(graph,{achievementSystem}),policy:base.checkpoints});
      return;
    }
    setSavePreview(null);
    usePlayerStore.getState().setIsPlaying(true);
    useRuntimeSessionStore.getState().start(graph,{entryNodeId,achievementSystem,initialState:clip ? {timelineTime:clip.startTime} : undefined});
  },[setError,setPreviewEntry]);
  useEffect(()=>{ const test=(event:Event)=>{const data=(event as CustomEvent<{nodeId:string;clipId:string}>).detail;void startPreview(data.nodeId,data.clipId);}; window.addEventListener('interaction:test',test);return()=>window.removeEventListener('interaction:test',test); },[startPreview]);
  const validation = project ? validateProject(project.graph,project.assets,previewEntry,project.achievements) : [];
  if (booting) return <main className="boot-state ii-ui" data-ui-scope><LoadingState>正在打开工作台…</LoadingState></main>;
  if (!actor||sessionExpired) return <main className="sign-in ii-ui" data-ui-scope><div className="brand"><Film size={28} /><span>Infinite<br />Interaction</span></div><form onSubmit={async event => { event.preventDefault(); const data = new FormData(event.currentTarget); setSaving(true); try { const previous=actorRef.current;const user = await api<Actor>('/api/auth', { method: 'POST', body: JSON.stringify({ username: data.get('username'), password: data.get('password') }) });if(previous&&previous.id!==user.id){navigationRef.current!.cancel();projectRef.current=null;setProject(null);setProjects([]);useProjectSessionStore.getState().resetSession();window.history.replaceState(null,'','/');routeRef.current=homeRoute;} actorRef.current = user; setActor(user);setSessionExpired(false); setError(''); await refreshList(); await navigationRef.current!.go(readWorkspaceRoute(window.location.href),'replace'); } catch (e) { setError(e instanceof Error ? e.message : '登录失败。'); } finally { setSaving(false); } }}><h1>{sessionExpired?'重新登录并继续创作':'登录创作工作台'}</h1>{sessionExpired&&<p className="muted">未提交内容仍保留在当前页面和本机恢复副本中。请使用原账号登录以继续保存。</p>}<FormField>账号<Input name="username" autoComplete="username" defaultValue={sessionExpired?actorRef.current?.username:''} required /></FormField><FormField>密码<Input name="password" type="password" autoComplete="current-password" required /></FormField>{error && <Notice tone="danger" role="alert" className="error-text">{error}</Notice>}<Button variant="primary" className="primary" disabled={saving}>{saving ? '正在登录…' : '登录'}</Button><p className="muted">使用你的账号登录创作工作台。</p></form><small>基于 OpenFMV</small></main>;
  return <div className={`workbench ${collapsed ? 'collapsed' : ''}`}>
    <aside className="project-nav ii-ui" data-ui-scope><Button aria-label="Infinite Interaction 项目首页" variant="ghost" className="brand" onClick={()=>void goHome()}><Film size={25} /><span>Infinite<br />Interaction</span></Button><Button variant="ghost" className="nav-item" aria-label="项目首页" title="项目首页" onClick={()=>void goHome()}><FolderOpen size={19} /><span>项目首页</span></Button>
    {project && <><div className="project-label" title={project.title}>{project.title}</div>{nav.filter(item => actor.modelConfigurationEnabled || item.id !== 'models').map(item => <Button variant="ghost" key={item.id} aria-label={item.label} title={item.label} className={`nav-item ${view === item.id || (view === 'studio' && item.id === 'story') ? 'active' : ''}`} onClick={() => void navigate(item.id)}><item.icon size={19} /><span>{item.label}</span></Button>)}</>}
    {!project&&actor.modelConfigurationEnabled&&nav.filter(item=>item.id==='models').map(item=><Button variant="ghost" key={item.id} aria-label={item.label} title={item.label} className={`nav-item ${view===item.id?'active':''}`} onClick={()=>void navigate(item.id)}><item.icon size={19}/><span>{item.label}</span></Button>)}
    <div className="nav-footer">{project&&(<div className="sidebar-save" data-ui-scope role="status"><span className="sidebar-save-label" title={saving?'保存中…':(dirty||pending.current)&&error?'保存失败，请重试':dirty||pending.current?'尚未保存':'云端已保存'}>{saving||dirty||pending.current?<AlertCircle size={16}/>:<Check size={16}/>}<span>{saving?'保存中…':(dirty||pending.current)&&error?'保存失败，请重试':dirty||pending.current?'尚未保存':'云端已保存'}</span></span><span>r{project.revision}</span><Button size="icon" aria-label="撤销" disabled={saving || !(project.canUndo || dirty)} onClick={() => void run([], 'undo')}><Undo2 size={16} /></Button><Button size="icon" aria-label="重做" disabled={saving || dirty || !project.canRedo} onClick={() => void run([], 'redo')}><Redo2 size={16} /></Button></div>)}<Button variant="ghost" className="nav-item" aria-label="外部 Agent" title="外部 Agent" onClick={()=>{setProposalId(null);setAgentOpen(true);}}><Settings2 size={19}/><span>外部 Agent</span></Button><Button variant="ghost" className="nav-item" aria-label={collapsed?'展开':'收起'} title={collapsed?'展开':'收起'} onClick={() => setCollapsed(!collapsed)}>{collapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}<span>{collapsed ? '展开' : '收起'}</span></Button><Button variant="ghost" className="nav-item" aria-label="退出" title="退出" onClick={async () => { if (modelEditing.current || dirty || pending.current) { setError('请先保存或导出修改，再退出。'); return; } await api('/api/auth', { method: 'DELETE' }); navigationRef.current!.cancel();actorRef.current=null;setActor(null); setProject(null); projectRef.current = null; }}><LogOut size={19} /><span>退出</span></Button></div></aside>
    <main className={`work-area ${project&&(view==='story'||view==='studio')?'':'ii-ui'}`} data-ui-scope={project&&(view==='story'||view==='studio')?undefined:''}>
      {error && <div role="alert" className="error-banner ii-ui" data-ui-scope><AlertCircle size={18} /><span>{error}</span>{project&&!(dirty||pending.current||recoveryPaused.current)&&<Button onClick={recover}>导出恢复数据</Button>}{project && (dirty || pending.current || recoveryPaused.current) && <><Button disabled={saving} onClick={() => void retry()}>重试保存</Button><Button onClick={recover}>导出恢复数据</Button><Button disabled={saving} onClick={event=>{reloadTrigger.current=event.currentTarget;setReloadError('');setReloadOpen(true);}}>重新载入</Button></>}<Button aria-label="关闭提示" onClick={() => setError('')}><X aria-hidden="true"/></Button></div>}
      {project && !!recoveryCopies.length && <section className="error-banner ii-ui" data-ui-scope role="status"><span>发现其他页面留下的恢复副本。恢复后会暂停自动保存，供你检查。</span>{recoveryCopies.map(copy => <Button key={copy.tabId} disabled={saving || dirty || !!pending.current} onClick={() => restoreCopy(copy, project.assets)}>恢复 {new Date(copy.updatedAt).toLocaleString('zh-CN')}</Button>)}<Button onClick={recover}>导出副本</Button><Button onClick={() => setRecoveryCopies([])}>暂不恢复</Button></section>}
      {!project&&view==='models'&&actor.modelConfigurationEnabled?<ModelConnectionsPage onEditingChange={modelEditingChanged}/>:!project ? <section className="page-content"><PageHeader as="div" className="page-title"><div><p className="eyebrow">你的创作空间</p><h1>项目</h1></div><Toolbar as="div" className="page-actions"><Button onClick={()=>setImportOpen(true)}>导入旧工程</Button><Button variant="primary" className="primary" onClick={() => setCreateOpen(true)}><Plus aria-hidden="true"/>新建项目</Button></Toolbar></PageHeader>{projects.length ? <div className="project-grid">{projects.map(p => <Button variant="surface" className="project-card" key={p.id} onClick={()=>void navigationRef.current!.go({projectId:p.id,view:'story'})}><div className="project-cover"><GitBranch size={36} /><span>{p.graph.nodes.length} 个场景</span></div><h2>{p.title}</h2><p>{new Date(p.updatedAt).toLocaleString('zh-CN')} 更新</p></Button>)}</div> : <EmptyState as="div" className="empty-state"><Film size={40} /><h2>让故事有不同的走向</h2><p>创建空白项目，或导入已有 OpenFMV 工程。</p><Toolbar as="div" className="page-actions"><Button onClick={()=>setImportOpen(true)}>导入旧工程</Button><Button variant="primary" className="primary" onClick={() => setCreateOpen(true)}>新建项目</Button></Toolbar></EmptyState>}</section> : <>

        {view === 'story' && <StoryCanvas project={project} disabled={saving} onCommand={run} selectedIds={canvasSelection} onSelected={setCanvasSelection} onAssets={() => void navigate('assets')} onOpen={openScene} viewport={viewport} onViewport={setViewport} />}
        {view === 'studio' && <div className="native-workspace"><div className="ii-ui ii-editor-header"><Button size="sm" className="back-link" onClick={() => void navigate('story')}><ArrowLeft size={16} />返回故事画布</Button><Button size="sm" className="scene-preview" onClick={() => void startPreview(selectedId)}><Play size={15} />试玩当前场景</Button></div><div className="native-timeline" inert={saving && !pending.current?.submittedGraph}><CheckpointEditorContext.Provider value={{policy:project.checkpoints,saving,onRun:run}}><Timeline achievementSystem={project.achievements} onExtractVideoFrame={operation => requestClipFrame(operation, { flush: () => controllerRef.current!.flush(), current: () => projectRef.current, dirty: () => useProjectSessionStore.getState().dirty })} onRequestMediaClip={() => void navigate('assets')} historyControls={{ undo: () => void run([], 'undo'), redo: () => void run([], 'redo'), canUndo: !saving && (project.canUndo || dirty), canRedo: !saving && !dirty && project.canRedo }} /></CheckpointEditorContext.Provider></div></div>}
        {view === 'project' && <section className="page-content"><PageHeader><div><p className="eyebrow">项目概况</p><h1>{project.title}</h1></div></PageHeader><div className="stats"><div><strong>{project.graph.nodes.length}</strong><span>场景</span></div><div><strong>{project.assets.length}</strong><span>素材</span></div><div><strong>{project.graph.edges.length}</strong><span>故事连线</span></div></div>{project.importSourceName&&<Card as="section" className="import-backup"><strong>旧工程原始备份</strong><p>{project.importSourceName} · 仅项目所有者可下载，用于迁移核对或恢复。</p><a href={`/api/projects/${project.id}/import-backup`} download>下载原始文件</a></Card>}{!!project.importCompatibility?.length&&<Card as="section" className="import-backup"><strong>只读兼容记录</strong><p>以下旧玩法已保留在原始备份和迁移记录中，不会进入当前播放器。请按提示手工重建后再移除原始备份。</p><div className="validation-list">{project.importCompatibility.map(item=><article className="validation-item warning" key={`${item.location}:${item.nodeId}`}><span>只读</span><p>{item.title} · {item.reason}<small>原位置：{item.location} · 类型：{item.nodeType}</small></p></article>)}</div></Card>}<ProjectSettings key={project.id} project={project} saving={saving} onRun={run}/><CheckpointSettings key={project.id+JSON.stringify(project.checkpoints)} project={project} saving={saving} onRun={run}/></section>}
        {view === 'references' && <section className="page-content"><PageHeader as="div" className="page-title"><div><p className="eyebrow">故事中的人与世界</p><h1>设定</h1></div><Button variant="primary" className="primary" disabled={referenceCategory==='other'} onClick={() => setRefEditing({ id: crypto.randomUUID(), category: referenceCategory, name: '', description: '', assetIds: [] })}><Plus aria-hidden="true"/>新建设定</Button></PageHeader><div className="tabs">{(['person','scene','voice','prop','other'] as const).map((category,i) => <Button key={category} className={category === referenceCategory ? 'active' : ''} onClick={() => setReferenceCategory(category)}>{['人物','场景','音色','道具','其他（历史资料）'][i]}</Button>)}</div><div className="reference-grid">{project.references.filter(r => r.category === referenceCategory).map(ref => <Card as="article" className="reference-card" key={ref.id}><h2>{ref.name}</h2><p>{ref.description || '待补齐简介'}</p><p>{ref.assetIds.length} 个文件 · {'schemaVersion' in ref?'已完成':'历史资料待整理'}</p>{ref.assetIds[0]&&project.assets.find(asset=>asset.id===ref.assetIds[0])?.type==='image'&&<img className="reference-cover" src={`/api/projects/${project.id}/assets/${ref.assetIds[0]}/content`} alt={`${ref.name}首张参考图`} loading="lazy"/>}<Button onClick={() => setRefEditing(ref)}>编辑</Button><Button onClick={async () => { if (await confirm({title:'移除设定',description:`移除“${ref.name}”？可以通过撤销恢复。`,confirmLabel:'移除',destructive:true})) void run([{ type: 'reference.remove', id: ref.id }]); }}>移除</Button></Card>)}</div>{!project.references.some(r => r.category === referenceCategory) && <EmptyState as="div" className="empty-state"><BookOpen size={32} /><h2>记录创作参考</h2><p>{referenceCategory === 'other'?'历史资料会保留在这里，可明确分类后补齐。':referenceCategory === 'voice' ? '保存音色说明及音频文件，作为创作参考。' : '填写名称与简介，选择图片文件后保存。'}</p></EmptyState>}</section>}
        {view === 'achievements' && <AchievementsPage key={project.id} project={project} onRun={operations=>run(operations)} registerLeaveGuard={registerAchievementGuard} onLocate={(nodeId,clipId)=>{if(clipId)useEditorSession.getState().remember(project.id,nodeId,{selectedClipId:clipId});openScene(nodeId);}}/>}
        {view === 'play' && <section className="page-content"><PageHeader><div><h1>试玩检查</h1><p>{previewEntry ? '从当前场景体验故事。' : '从项目入口体验故事。'} 玩家操作不会写回项目。</p></div></PageHeader><div className="validation-list">{validation.map((issue,index)=><article className={`validation-item ${issue.severity}`} key={`${issue.code}-${index}`}><span>{issue.severity==='error'?'需要修复':'提醒'}</span><p>{issue.message}</p>{issue.nodeId&&<Button onClick={()=>{if(issue.clipId){useEditorSession.getState().remember(project.id,issue.nodeId!,{selectedClipId:issue.clipId});openScene(issue.nodeId!);}else setMenuId(issue.nodeId!);}}>定位问题</Button>}</article>)}</div>{!validation.length&&<p>检查通过，可以试玩。</p>}<Button variant="primary" className="primary" disabled={validation.some(i=>i.severity==='error')||!project.graph.nodes.length} onClick={()=>void startPreview(previewEntry)}>开始试玩</Button></section>}

        {view === 'assets' && <MediaLibrary key={project.id} projectId={project.id} onReady={updateAssets} focusAssetId={assetFocusId} onClearFocus={()=>setAssetFocusId(null)} targetName={project.graph.nodes.find(n => n.id === selectedId)?.data.title} canAdopt={!!selectedId && !saving && !dirty && !pending.current} onAdopt={async asset => {
          const base = projectRef.current; const scene = base?.graph.nodes.find(n => n.id === selectedId);
          if (!base || !scene || asset.type === 'text') throw new Error('请先选择要采用素材的场景。');
          const timeline = ensureNodeTimeline(scene.data.timeline);
          const clip = createMediaClipFromTimelineAsset({ type: asset.type, src: asset.path, name: asset.name, assetId: asset.id, startTime: Math.max(0, ...timeline.tracks.flatMap(t => t.clips.map(c => c.startTime + c.duration))), metadata: asset.metadata });
          if (!timeline.tracks.some(t => t.clips.length)) timeline.duration = clip.duration;
          const applied = await run([{ type: 'timeline.replace', id: scene.id, timeline: insertTimelineClip({ timeline, clip }) as unknown as Record<string,unknown> }]);
          if (applied) openScene(scene.id);
        }} />}
        {view==='models'&&actor.modelConfigurationEnabled&&<ModelConnectionsPage onEditingChange={modelEditingChanged}/>}
        {view === 'publish' && <PublishPage key={project.id} projectId={project.id} ownerId={actor.id} revision={project.revision} unsaved={saving||dirty||!!pending.current} onLocate={issue=>{if(issue.clipId){useEditorSession.getState().remember(project.id,issue.nodeId!,{selectedClipId:issue.clipId});openScene(issue.nodeId!);}else{setMenuId(issue.nodeId!);void navigationRef.current!.go({projectId:project.id,view:'story'});}}} />}
        {view==='workshop'&&<section className="page-content workshop-page workshop-wall-page"><ConversationPanel key={project.id} projectId={project.id} focusJob={jobFocus?.projectId===project.id?jobFocus:null} mode={workshopTab} onError={setError} onSwitchToGenerate={()=>{void navigationRef.current!.go({projectId:project.id,view:'workshop',workshopTab:'generate'});}} references={project.references} referenceImages={project.assets.filter(asset=>asset.type==='image'&&validVideoReferenceImage(asset.metadata,asset.metadata?.size)).map(asset=>({id:asset.id,name:asset.name}))} onOpenResultAsset={assetId=>{setAssetFocusId(assetId);void navigationRef.current!.go({projectId:project.id,view:'assets'});}} onSaveAsReference={async (assetId)=>{try{const listing=await api<MediaListing>(`/api/projects/${project.id}/assets`);const asset=listing.assets.find(item=>item.id===assetId&&item.type==='image'&&item.status==='ready');if(!asset)throw new Error('生成图片尚未进入当前项目素材库。');updateAssets(listing.assets);if(!await navigationRef.current!.go({projectId:project.id,view:'references'}))return;setReferenceCategory('person');setFromGeneratedImage(true);setRefEditing({id:crypto.randomUUID(),category:'person',name:'',description:'',assetIds:[assetId]});}catch(error){setError(error instanceof Error?error.message:'打开新建设定失败。');}}} onOpenSourceScene={openScene} sourceScenes={project.graph.nodes.filter(isPlayableSceneNode).map(node=>({id:node.id,title:node.data.title||node.id,clipIds:(node.data.timeline?.tracks??[]).flatMap(track=>track.clips.map(clip=>clip.id)),media:(node.data.timeline?.tracks??[]).flatMap(track=>track.clips.flatMap(clip=>clip.type==='button'||clip.type==='achievement'?[]:[{id:clip.id,name:clip.name||clip.id,assetId:clip.assetId}]))}))} adoptionScenes={project.graph.nodes.filter(isPlayableSceneNode).map(node=>({id:node.id,title:node.data.title||node.id,endTime:Math.max(0,...(node.data.timeline?.tracks??[]).flatMap(track=>track.clips.map(clip=>clip.startTime+clip.duration)))}))} replacementTargets={project.graph.nodes.filter(isPlayableSceneNode).flatMap(node=>(node.data.timeline?.tracks??[]).flatMap(track=>track.clips.filter(clip=>clip.type==='video').map(clip=>({sceneId:node.id,sceneTitle:node.data.title||node.id,clipId:clip.id,clipName:clip.name||clip.id,duration:clip.duration,startTime:clip.startTime,expectedClip:clip as unknown as Record<string,unknown>,expectedTimeline:node.data.timeline as unknown as Record<string,unknown>,interactionWindows:(node.data.timeline?.tracks??[]).flatMap(other=>other.clips.flatMap(item=>item.type==='button'?[{id:item.id,label:item.label||item.id,startTime:item.startTime,duration:item.duration,template:item.template,relatedMediaClipId:item.relatedMediaClipId}]:[]))}))))} onAdopt={async(jobId,sceneId,startTime)=>{
          const current=projectRef.current;if(!current||current.id!==project.id)return false;
          const applied=await run([{type:'generation.insert',jobId,sceneId,startTime}]);
          if(!applied)return false;
          try{const fresh=await api<CloudProject>(`/api/projects/${current.id}`);updateAssets(fresh.assets);}catch{setError('插入已保存，但素材列表刷新失败；重新打开项目后可查看。');}
          openScene(sceneId);return true;
        }} onReplace={async(jobId,target,shorterPolicy)=>{
          const current=projectRef.current;if(!current||current.id!==project.id)return false;
          const applied=await run([{type:'generation.replace',jobId,sceneId:target.sceneId,clipId:target.clipId,expectedClip:target.expectedClip,expectedTimeline:target.expectedTimeline,shorterPolicy}]);
          if(!applied)return false;
          try{const fresh=await api<CloudProject>(`/api/projects/${current.id}`);updateAssets(fresh.assets);}catch{setError('替换已保存，但素材列表刷新失败；重新打开项目后可查看。');}
          openScene(target.sceneId);return true;
        }}/></section>}
      </>}
    </main>
    {confirmation}
    {savePreview&&actor.id===savePreview.scope.player&&project?.id===savePreview.scope.workId&&String(project.revision)===savePreview.scope.versionId
      ? <RememberPlayer key={JSON.stringify(savePreview.scope)} title={project.title+' · 试玩'} context={savePreview}
          practice={savePreview.program.graph.nodes.some(n=>n.data.timeline?.tracks.some(t=>t.clips.some(c=>c.type==='button'&&c.activity?.version===2&&c.activity.kind==='native')))}
          close={()=>setSavePreview(null)}><Player componentBase={project?'/api/projects/'+project.id+'/components':undefined}/></RememberPlayer>
      : <Player componentBase={project?'/api/projects/'+project.id+'/components':undefined}/>}
    <Dialog.Root open={reloadOpen} onOpenChange={value=>{if(!value&&!reloadBusy)setReloadOpen(false);}}><Dialog.Portal><Dialog.Overlay /><Dialog.Content  onCloseAutoFocus={event=>event.preventDefault()}><Dialog.Title>重新载入云端项目</Dialog.Title><Dialog.Description>这会放弃当前页面尚未保存的修改，并载入云端最新版本。请先导出恢复数据；生成任务、候选素材和供应商费用不会因重新载入而删除。</Dialog.Description>{reloadError&&<Notice tone="danger" role="alert" className="error-text">{reloadError}</Notice>}<footer><Button type="button" disabled={reloadBusy} onClick={()=>{setReloadOpen(false);recover();}}>导出恢复数据</Button><Button type="button" disabled={reloadBusy} onClick={()=>setReloadOpen(false)}>继续检查</Button><Button variant="primary" type="button" className="primary" disabled={reloadBusy} onClick={()=>void reloadLatest()}>{reloadBusy?'正在载入…':'放弃本页修改并载入'}</Button></footer></Dialog.Content></Dialog.Portal></Dialog.Root>
    <RecoveryDialog data={recoveryExport} onClose={() => setRecoveryExport(null)} />
    <ImportProjectDialog open={importOpen} onOpenChange={setImportOpen} onError={setError} onImported={async p=>{await navigationRef.current!.go({projectId:p.id,view:'story'},'push',p);await refreshList();}}/>
    <ExternalAgentDialog open={agentOpen} onOpenChange={value=>{setAgentOpen(value);if(!value&&proposalId){setProposalId(null);const url=new URL(window.location.href);url.searchParams.delete('proposal');window.history.replaceState(null,'',url.pathname+url.search+url.hash);}}} proposalId={proposalId} onApplied={()=>{void refreshList();const current=projectRef.current;if(current)void api<CloudProject>(`/api/projects/${current.id}`).then(next=>selectProject(next,false)).catch(()=>{});}}/>
    <Dialog.Root open={createOpen} onOpenChange={setCreateOpen}><Dialog.Portal><Dialog.Overlay  /><Dialog.Content ><Dialog.Title>新建项目</Dialog.Title><Dialog.Description>从一份空白故事画布开始。</Dialog.Description><form onSubmit={async event => { event.preventDefault(); const title = new FormData(event.currentTarget).get('title'); setSaving(true); try { const p = await api<CloudProject>('/api/projects', { method: 'POST', body: JSON.stringify({ title }) }); await navigationRef.current!.go({projectId:p.id,view:'story'},'push',p);setCreateOpen(false);await refreshList(); } catch (e) { setError((e as Error).message); } finally { setSaving(false); } }}><FormField>项目名称<Input autoFocus name="title" placeholder="给故事起个名字" required maxLength={120} /></FormField><footer><Dialog.Close asChild><Button type="button">取消</Button></Dialog.Close><Button variant="primary" className="primary" disabled={saving}>创建项目</Button></footer></form></Dialog.Content></Dialog.Portal></Dialog.Root>
    {project && menuNode && <SceneDialog key={menuNode.id} project={project} node={menuNode} outputId={menuOutputId} saving={saving} onRun={run} onClose={() => { setMenuId(null); setMenuOutputId(null); }} />}

    {project&&refEditing&&<ReferenceDialog key={refEditing.id} project={project} reference={refEditing} fromGeneratedImage={fromGeneratedImage} saving={saving} onRun={run} onGenerateImage={()=>{setRefEditing(null);setFromGeneratedImage(false);void navigate('workshop');}} onClose={()=>{setRefEditing(null);setFromGeneratedImage(false);}}/>}
  </div>;
}
