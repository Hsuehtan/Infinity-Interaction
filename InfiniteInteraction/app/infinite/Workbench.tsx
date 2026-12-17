'use client';
import {normalizeDocument, normalizeInteractions} from '../../shared/normalize-interactions';
import { Notice } from '@/app/_components/ui/surface';
import { FormField, PageHeader, EmptyState, Card, LoadingState } from '@/app/_components/ui/surface';
import { useConfirmation } from '@/app/_components/ui/confirmation';
import { Input } from '@/app/_components/ui/input';
import { Button } from '@/app/_components/ui/button';

import AchievementsPage from './achievements/AchievementsPage';
import {requestClipFrame} from './frame-extraction-client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { BookOpen, Play, ArrowLeft, AlertCircle, Plus, X } from 'lucide-react';
import WorkspaceFrame from './WorkspaceFrame';
import SignIn from './SignIn';
import ProjectHome, { rememberProjectScene } from './ProjectHome';
import { readView, shortCodes, viewKey } from './story-layout';
import type { Viewport } from '@xyflow/react';
import * as Dialog from '@/app/_components/ui/dialog';
import PlayCheck from './PlayCheck';
import { inspectPreview,trialGraph } from './preview-scope';
import type { ProjectIssue } from '../../shared/validate-project';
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
  const [view, setView] = useState<View>('story');
  const [settingsDirty,setSettingsDirty]=useState(false);
  const [jobFocus,setJobFocus]=useState<{id:string;projectId:string;nonce:number}|null>(null);
  const {confirm,confirmation}=useConfirmation(`${project?.id}:${view}`);
  const [workshopTab,setWorkshopTab] = useState<'generate'|'history'>('generate');
  const [assetFocusId,setAssetFocusId] = useState<string|null>(null);
  const routeRef = useRef<WorkspaceRoute>(homeRoute);
  const navigationRef = useRef<WorkspaceNavigator | null>(null);
  const [error, setError] = useState(''), [saving, setSaving] = useState(false), [dirty, setDirty] = useState(false);
  const [reloadOpen,setReloadOpen]=useState(false),[reloadBusy,setReloadBusy]=useState(false),[reloadError,setReloadError]=useState('');
  const reloadTrigger=useRef<HTMLElement|null>(null);
  const [createError,setCreateError]=useState('');
  const [createOpen, setCreateOpen] = useState(false), [importOpen,setImportOpen]=useState(false), [menuId, setMenuId] = useState<string | null>(null), [refEditing, setRefEditing] = useState<ReferenceEditorInput | null>(null);
  const [agentOpen,setAgentOpen]=useState(false),[proposalId,setProposalId]=useState<string|null>(null);
  const [fromGeneratedImage,setFromGeneratedImage]=useState(false);
  const [referenceCategory, setReferenceCategory] = useState<Reference['category']>('person');
  const [savePreview,setSavePreview]=useState<SaveContext|null>(null);
  const [previewStops,setPreviewStops] = useState(new Map<string,ProjectIssue>());
  const [viewport, setViewport] = useState<Viewport>();
  const [revealId,setRevealId]=useState<string>();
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
    const restored = { ...normalizeDocument(copy.base), assets };
    // Preserve the exact request body for commandId replay. The server returns
    // a normalized response or rejects stale revisions and legacy writes.
    recoveryPaused.current = true; pending.current = copy.pending?.submittedGraph
      ? {...copy.pending,submittedGraph:normalizeInteractions(copy.pending.submittedGraph)} : copy.pending;
    projectRef.current = restored; setProject(restored); install(restored);
    if (copy.graph) useProjectSessionStore.setState({ ...normalizeInteractions(copy.graph), dirty: true });
    setDirty(!!copy.graph); setRecoveryCopies([]); persistRecovery();
    setError('已恢复未完成的修改。请重试保存或导出恢复数据；如其他页面已更新项目，保存会提示版本冲突。');
  }, [persistRecovery,setDirty,setRecoveryCopies,setError]);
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
  const refreshList = useCallback(async () => {
    const owner=actorRef.current;
    const list=await api<CloudProject[]>('/api/projects');
    if(owner && actorRef.current===owner)setProjects(list);
  }, []);
  useEffect(()=>{const expired=()=>{if(actorRef.current){persistRecovery();setSessionExpired(true);setError('登录已过期，请重新登录。');}};window.addEventListener('interaction:auth-required',expired);return()=>window.removeEventListener('interaction:auth-required',expired);},[persistRecovery]);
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
  const sceneGuard=useRef<(()=>Promise<boolean>)|null>(null);
  const registerSceneGuard=useCallback((guard:(()=>Promise<boolean>)|null)=>{sceneGuard.current=guard;},[]);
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
    flush: async () => {if(sceneGuard.current&&!await sceneGuard.current())throw new NavigationCancelled();if(achievementLeaveGuard.current&&!await achievementLeaveGuard.current())throw new NavigationCancelled();if(modelEditing.current)throw new Error('请先保存或关闭模型配置弹窗，再切换页面。');return controllerRef.current!.flush();},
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
      if(route.view==='studio' && route.projectId && route.sceneId && actorRef.current){
        rememberProjectScene(actorRef.current.id,route.projectId,route.sceneId);
      }
      setRevealId(!changedProject && routeRef.current.view==='studio' && route.view==='story' ? route.sceneId : undefined);
      setView(route.view);setWorkshopTab(route.workshopTab ?? 'generate');
      setJobFocus(previous=>route.projectId&&route.jobId?{id:route.jobId,projectId:route.projectId,nonce:(previous?.nonce??0)+1}:null);
      routeRef.current=route;
      const href=workspaceHref(route);
      if(mode==='replace')window.history.replaceState(null,'',href);
      else if(window.location.pathname+window.location.search+window.location.hash!==href)window.history.pushState(null,'',href);
    },
  });
  useEffect(()=>{
    // A browser history step may emit both popstate and hashchange. The second
    // event must not supersede the first event's pending leave confirmation.
    let following:string|undefined;
    const follow=()=>{
      const target=window.location.href;
      if(!actorRef.current||following===target||workspaceHref(routeRef.current)===location.pathname+location.search+location.hash)return;
      following=target;
      void navigationRef.current!.go(readWorkspaceRoute(target),'replace').finally(()=>{
        if(following===target)following=undefined;
      });
    };
    window.addEventListener('popstate',follow);window.addEventListener('hashchange',follow);
    return()=>{window.removeEventListener('popstate',follow);window.removeEventListener('hashchange',follow);};
  },[]);
  const run = useCallback((operations: Operation[], action: 'edit' | 'undo' | 'redo' = 'edit') => controllerRef.current!.run(operations, action), []);
  nativeSave.current = async () => { await controllerRef.current!.flush(); };
  useEffect(() => {
    const historyKey = (event: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"],dialog[open]') || !project || view === 'studio' || event.defaultPrevented || event.repeat || event.altKey || !(event.metaKey || event.ctrlKey)) return;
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
  useEffect(()=>{if(reloadOpen||!reloadTrigger.current)return;const target=reloadTrigger.current.isConnected?reloadTrigger.current:document.querySelector<HTMLElement>('.project-nav .nav-item.active,.sidebar-trigger button');target?.focus();reloadTrigger.current=null;},[reloadOpen]);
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
    const {blocking,stops}=inspectPreview(base,graph,entryNodeId);
    if(blocking.length){
      await navigationRef.current!.go({projectId:base.id,view:'play',sceneId:entryNodeId??undefined});
      return;
    }
    setPreviewStops(stops);
    const clip=graph.nodes.find(n=>n.id===entryNodeId)?.data.timeline?.tracks.flatMap(t=>t.clips).find(c=>c.id===clipId);
    const achievementSystem=base.achievements||graph.nodes.some(n=>n.data.timeline?.tracks.some(t=>t.clips.some(c=>c.type==='button'&&c.activity)))?{...(base.achievements??{version:1 as const,definitions:[],components:[]}),assetUrls:Object.fromEntries(base.assets.map(a=>[a.id,`/api/projects/${base.id}/assets/${a.id}/content`]))}:undefined;
    if(!entryNodeId&&!clip&&base.checkpoints?.enabled&&actorRef.current){
      setSavePreview({scope:{environment:'preview',player:actorRef.current.id,workId:base.id,versionId:String(base.revision)},
        program:compileRuntimeGraph(graph,{achievementSystem}),policy:base.checkpoints});
      return;
    }
    setSavePreview(null);
    usePlayerStore.getState().setIsPlaying(true);
    useRuntimeSessionStore.getState().start(trialGraph(graph,stops),{entryNodeId,achievementSystem,initialState:clip ? {timelineTime:clip.startTime} : undefined});
  },[setError,setPreviewStops]);
  useEffect(()=>{ const test=(event:Event)=>{const data=(event as CustomEvent<{nodeId:string;clipId:string}>).detail;void startPreview(data.nodeId,data.clipId);}; window.addEventListener('interaction:test',test);return()=>window.removeEventListener('interaction:test',test); },[startPreview]);
  const scene = project?.graph.nodes.find(n => n.id===selectedId);
  const codes = React.useMemo(()=>{
    if(!project||!actor||!['studio','play','achievements'].includes(view))return undefined;
    return shortCodes(project.graph.nodes,readView(viewKey(project.id,actor.id),project.graph).order);
  },[actor,project,view]);
  const locate = async ({nodeId,clipId,referenceId,code}:{code?:string;nodeId?:string;clipId?:string;referenceId?:string})=>{
    if(!project)return;
    if(referenceId){
      const ref=project.references.find(r=>r.id===referenceId);
      if(!ref){setError('找不到该设定，请刷新后重试。');return;}
      if(await navigationRef.current!.go({projectId:project.id,view:'references'})){
        setReferenceCategory(ref.category);
        setFromGeneratedImage(false);
        setRefEditing(ref);
      }
      return;
    }
    const node=project.graph.nodes.find(n=>n.id===nodeId);
    if(!node){setError('找不到该场景，请刷新后重试。');return;}
    const clip=node.data.timeline?.tracks.flatMap(track=>track.clips).find(c=>c.id===clipId);
    if(clip){
      useEditorSession.getState().remember(project.id,node.id,{selectedClipId:clip.id,playhead:clip.startTime});
      openScene(node.id);
    }else if(code==='EMPTY_SCENE'){
      openScene(node.id);
    }else if(await navigationRef.current!.go({projectId:project.id,view:'story',sceneId:node.id})){
      setCanvasSelection([node.id]);
      setMenuId(node.id);
    }
  };
  const author = {
    title:project?.title,codes,stops:previewStops,
    edit:(nodeId:string,clipId?:string)=>{
      setSavePreview(null);
      if(clipId) void locate({nodeId,clipId});
      else openScene(nodeId);
    },
  };
  async function finishGeneration(id:string,sceneId:string,action:string){
    const active=()=>projectRef.current?.id===id && routeRef.current.view==='workshop';
    if(!active())return true;
    try{
      const fresh=await api<CloudProject>('/api/projects/'+id);
      if(active()&&fresh.revision===projectRef.current?.revision)updateAssets(fresh.assets);
    }catch{
      if(active())setError(action+'已保存，但素材列表刷新失败，重新打开项目后可查看。');
    }
    if(active())openScene(sceneId);
    return true;
  }
  function resetAccount(){
    // Pending writes are per account. Their recovery copies stay under the old
    // owner and must never be retried or displayed by the next signed-in user.
    navigationRef.current!.cancel();
    projectRef.current=null;
    pending.current=null;
    recoveryPaused.current=false;
    achievementLeaveGuard.current=null;sceneGuard.current=null;setRevealId(undefined);
    modelEditing.current=false;
    routeRef.current=homeRoute;
    window.history.replaceState(null,'','/');
    setProject(null);setProjects([]);setView('story');
    setRecoveryCopies([]);setRecoveryExport(null);setReloadOpen(false);setReloadError('');
    setDirty(false);setSettingsDirty(false);setError('');
    setCreateOpen(false);setImportOpen(false);setCreateError('');
    setAgentOpen(false);setProposalId(null);setMenuId(null);setMenuOutputId(null);
    setRefEditing(null);setReferenceCategory('person');setFromGeneratedImage(false);
    setViewport(undefined);setCanvasSelection([]);setAssetFocusId(null);setJobFocus(null);
    setSavePreview(null);setPreviewStops(new Map());
    configureCloudProjectCache(null);
    useEditorStore.getState().setSelectedNodeId(null);
    useProjectSessionStore.getState().resetSession();
    useRuntimeSessionStore.getState().stop();
    usePlayerStore.getState().reset();
  }
  if (booting) return <main className="boot-state ii-ui" data-ui-scope><LoadingState>正在打开工作台…</LoadingState></main>;
  const login=(!actor||sessionExpired)&&<SignIn expired={sessionExpired} username={actorRef.current?.username}
    saving={saving} error={error} onSubmit={async event=>{
      event.preventDefault();
      const data=new FormData(event.currentTarget);
      setSaving(true);
      try{
        const previous=actorRef.current;
        const user=await api<Actor>('/api/auth',{method:'POST',body:JSON.stringify({username:data.get('username'),password:data.get('password')})});
        if(previous&&previous.id!==user.id)resetAccount();
        actorRef.current=user;
        setActor(user);setSessionExpired(false);setError('');
        await refreshList();
        if(previous?.id===user.id&&projectRef.current){
          if(pending.current||recoveryPaused.current)setError('登录成功，请检查尚未保存的修改。');
          return;
        }
        await navigationRef.current!.go(readWorkspaceRoute(window.location.href),'replace');
      }catch(e){setError(e instanceof Error?e.message:'登录失败。');}
      finally{setSaving(false);}
    }}/>;
  if(!actor)return login;
  return <>{login}
    <React.Activity mode={sessionExpired?'hidden':'visible'} key={actor.id}>
    <WorkspaceFrame viewerId={actor.id} project={project} view={view}
      canConfigure={actor.modelConfigurationEnabled} canEditScene={!!scene}
      saving={saving} dirty={dirty||!!pending.current} failed={!!(pending.current||recoveryPaused.current||(dirty&&error))}
      settingsDirty={settingsDirty} onHome={()=>void goHome()} onNavigate={id=>void navigate(id)}
      onHistory={action=>void run([],action)} onAgent={()=>{setProposalId(null);setAgentOpen(true);}}
      onLogout={async()=>{
        if(saving||modelEditing.current||dirty||pending.current||recoveryPaused.current){
          setError('请先保存或导出修改，再退出。');return;
        }
        if(sceneGuard.current&&!await sceneGuard.current())return;
        if(achievementLeaveGuard.current&&!await achievementLeaveGuard.current())return;
        try{
          await api('/api/auth',{method:'DELETE'});
          resetAccount();
          actorRef.current=null;setActor(null);
        }catch(e){setError(e instanceof Error?e.message:'退出失败，请重试。');}
      }}>
      {!error && project && !saving && (pending.current||recoveryPaused.current) &&
        <div role="alert" className="error-banner ii-ui" data-ui-scope>
          <span>修改尚未保存</span><Button onClick={()=>setError('请重试保存或导出恢复数据。')}>查看恢复选项</Button>
        </div>}
      {error && <div role="alert" className="error-banner ii-ui" data-ui-scope><AlertCircle size={18} /><span>{error}</span>{project&&!(dirty||pending.current||recoveryPaused.current)&&<Button onClick={recover}>导出恢复数据</Button>}{project && (dirty || pending.current || recoveryPaused.current) && <><Button disabled={saving} onClick={() => void retry()}>重试保存</Button><Button onClick={recover}>导出恢复数据</Button><Button disabled={saving} onClick={event=>{reloadTrigger.current=event.currentTarget;setReloadError('');setReloadOpen(true);}}>重新载入</Button></>}<Button aria-label="关闭提示" onClick={() => setError('')}><X aria-hidden="true"/></Button></div>}
      {project && !!recoveryCopies.length && <section className="error-banner ii-ui" data-ui-scope role="status"><span>发现其他页面留下的恢复副本。恢复后会暂停自动保存，供你检查。</span>{recoveryCopies.map(copy => <Button key={copy.tabId} disabled={saving || dirty || !!pending.current} onClick={() => restoreCopy(copy, project.assets)}>恢复 {new Date(copy.updatedAt).toLocaleString('zh-CN')}</Button>)}<Button onClick={recover}>导出副本</Button><Button onClick={() => setRecoveryCopies([])}>暂不恢复</Button></section>}
      {!project&&view==='models'&&actor.modelConfigurationEnabled?<ModelConnectionsPage onEditingChange={modelEditingChanged}/>:!project ?
        <ProjectHome projects={projects} actorId={actor.id} onCreate={()=>{setCreateError('');setCreateOpen(true);}} onImport={()=>setImportOpen(true)}
          onOpen={(projectId,sceneId)=>void navigationRef.current!.go({projectId,view:sceneId?'studio':'story',sceneId})}/> : <>

        {view === 'story' && <StoryCanvas revealId={revealId} key={project.id} viewerId={actor.id} project={project} disabled={saving} onCommand={run} selectedIds={canvasSelection} onSelected={selectOnCanvas} onAssets={() => void navigate('assets')} onOpen={openScene} viewport={viewport} onViewport={setViewport} />}
        {view === 'studio' && <div className="native-workspace"><div className="ii-ui ii-editor-header"><Button size="sm" className="back-link" onClick={() => void navigate('story')}><ArrowLeft size={16} />返回故事画布</Button><Button size="sm" className="scene-preview" onClick={() => void startPreview(selectedId)}><Play size={15} />试玩当前场景</Button>{scene&&<><strong title={nodeTitle(scene)}>{nodeTitle(scene)}</strong><small>{codes?.get(scene.id)}</small></>}</div><div className="native-timeline" inert={saving && !pending.current?.submittedGraph}><Timeline sceneCodes={codes} onOpenAchievements={() => void navigate('achievements')} achievementSystem={project.achievements} onExtractVideoFrame={operation => requestClipFrame(operation, { flush: () => controllerRef.current!.flush(), current: () => projectRef.current, dirty: () => useProjectSessionStore.getState().dirty })} onRequestMediaClip={() => void navigate('assets')} historyControls={{ undo: () => void run([], 'undo'), redo: () => void run([], 'redo'), canUndo: !saving && (project.canUndo || dirty), canRedo: !saving && !dirty && project.canRedo }} /></div></div>}
        {view === 'project' && <section className="page-content project-overview"><PageHeader><div><p className="eyebrow">项目概况</p><h1>{project.title}</h1></div></PageHeader><div className="stats"><div><strong>{project.graph.nodes.length}</strong><span>场景</span></div><div><strong>{project.assets.length}</strong><span>素材</span></div><div><strong>{project.graph.edges.length}</strong><span>故事连线</span></div></div>{project.importSourceName&&<Card as="section" className="import-backup"><strong>旧工程原始备份</strong><p>{project.importSourceName} · 仅项目所有者可下载，用于迁移核对或恢复。</p><a href={`/api/projects/${project.id}/import-backup`} download>下载原始文件</a></Card>}{!!project.importCompatibility?.length&&<Card as="section" className="import-backup"><strong>只读兼容记录</strong><p>以下旧玩法已保留在原始备份和迁移记录中，不会进入当前播放器。请按提示手工重建后再移除原始备份。</p><div className="validation-list">{project.importCompatibility.map(item=><article className="validation-item warning" key={`${item.location}:${item.nodeId}`}><span>只读</span><p>{item.title} · {item.reason}<small>原位置：{item.location} · 类型：{item.nodeType}</small></p></article>)}</div></Card>}<ProjectSettings hasPendingSave={!!pending.current||recoveryPaused.current} registerLeaveGuard={registerAchievementGuard} onDirtyChange={setSettingsDirty} key={project.id} project={project} saving={saving} onRun={run}/></section>}
        {view === 'references' && <section className="page-content"><PageHeader as="div" className="page-title"><div><p className="eyebrow">故事中的人与世界</p><h1>设定</h1></div><Button variant="primary" className="primary" disabled={referenceCategory==='other'} onClick={() => setRefEditing({ id: crypto.randomUUID(), category: referenceCategory, name: '', description: '', assetIds: [] })}><Plus aria-hidden="true"/>新建设定</Button></PageHeader><div className="tabs">{(['person','scene','voice','prop','other'] as const).map((category,i) => <Button key={category} className={category === referenceCategory ? 'active' : ''} onClick={() => setReferenceCategory(category)}>{['人物','场景','音色','道具','其他（历史资料）'][i]}</Button>)}</div>{referenceCategory==='other'&&<Notice tone="neutral">此分类只保留历史资料，编辑时可以重新归类。<Button size="sm" variant="link" onClick={()=>setReferenceCategory('person')}>前往人物</Button></Notice>}<div className="reference-grid">{project.references.filter(r => r.category === referenceCategory).map(ref => <Card as="article" className="reference-card" key={ref.id}><h2>{ref.name}</h2><p>{ref.description || '待补齐简介'}</p><p>{ref.assetIds.length} 个文件 · {'schemaVersion' in ref?'已完成':'历史资料待整理'}</p>{ref.assetIds[0]&&project.assets.find(asset=>asset.id===ref.assetIds[0])?.type==='image'&&<img className="reference-cover" src={`/api/projects/${project.id}/assets/${ref.assetIds[0]}/content`} alt={`${ref.name}首张参考图`} loading="lazy"/>}<Button onClick={() => setRefEditing(ref)}>编辑</Button><Button onClick={async () => { if (await confirm({title:'移除设定',description:`移除“${ref.name}”？可以通过撤销恢复。`,confirmLabel:'移除',destructive:true})) void run([{ type: 'reference.remove', id: ref.id }]); }}>移除</Button></Card>)}</div>{!project.references.some(r => r.category === referenceCategory) && <EmptyState as="div" className="empty-state"><BookOpen size={32} /><h2>记录创作参考</h2><p>{referenceCategory === 'other'?'历史资料会保留在这里，可明确分类后补齐。':referenceCategory === 'voice' ? '保存音色说明及音频文件，作为创作参考。' : '填写名称与简介，选择图片文件后保存。'}</p></EmptyState>}</section>}
        {view === 'achievements' && <AchievementsPage key={project.id} project={project} onRun={operations=>run(operations)} registerLeaveGuard={registerAchievementGuard} onLocate={(nodeId,clipId)=>{if(clipId)useEditorSession.getState().remember(project.id,nodeId,{selectedClipId:clipId});openScene(nodeId);}}/>}
        {view === 'play' && <PlayCheck project={project} current={scene} codes={codes}
          busy={saving||dirty||!!pending.current} onStart={startPreview} onLocate={locate}
          onStory={()=>void navigate('story')} onCreateStart={async()=>{
            const id=crypto.randomUUID();
            if(projectRef.current?.id!==project.id||projectRef.current.graph.nodes.length)return;
            const saved=await run([{type:'scene.create',id,kind:'start',title:'开始',position:{x:0,y:0}}]);
            if(saved)await navigationRef.current!.go({projectId:project.id,view:'story',sceneId:id});
          }}/>}
        {view === 'assets' && <MediaLibrary key={project.id} projectId={project.id} onReady={assets=>{if(projectRef.current?.id===project.id)updateAssets(assets);}} focusAssetId={assetFocusId} onClearFocus={()=>setAssetFocusId(null)} targetName={scene?nodeTitle(scene):undefined}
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
          canAdopt={!!selectedId && !saving && !dirty && !pending.current} onAdopt={async asset => {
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
        {view==='models'&&actor.modelConfigurationEnabled&&<ModelConnectionsPage onEditingChange={modelEditingChanged}/>}
        {view === 'publish' && <PublishPage project={project} key={project.id} projectId={project.id} ownerId={actor.id} revision={project.revision} unsaved={saving||dirty||!!pending.current} onLocate={locate} />}
        {view==='workshop'&&<section className="page-content workshop-page workshop-wall-page"><ConversationPanel key={project.id} projectId={project.id} focusJob={jobFocus?.projectId===project.id?jobFocus:null} mode={workshopTab} onError={setError} onSwitchToGenerate={()=>{void navigationRef.current!.go({projectId:project.id,view:'workshop',workshopTab:'generate'});}} references={project.references} referenceImages={project.assets.filter(asset=>asset.type==='image'&&validVideoReferenceImage(asset.metadata,asset.metadata?.size)).map(asset=>({id:asset.id,name:asset.name}))} onOpenResultAsset={assetId=>{setAssetFocusId(assetId);void navigationRef.current!.go({projectId:project.id,view:'assets'});}} onSaveAsReference={async (assetId)=>{try{const listing=await api<MediaListing>(`/api/projects/${project.id}/assets`);if(projectRef.current?.id!==project.id||routeRef.current.view!=='workshop')return;const asset=listing.assets.find(item=>item.id===assetId&&item.type==='image'&&item.status==='ready');if(!asset)throw new Error('生成图片尚未进入当前项目素材库。');updateAssets(listing.assets);if(!await navigationRef.current!.go({projectId:project.id,view:'references'}))return;setReferenceCategory('person');setFromGeneratedImage(true);setRefEditing({id:crypto.randomUUID(),category:'person',name:'',description:'',assetIds:[assetId]});}catch(error){setError(error instanceof Error?error.message:'打开新建设定失败。');}}} onOpenSourceScene={openScene} sourceScenes={project.graph.nodes.filter(isPlayableSceneNode).map(node=>({id:node.id,title:node.data.title||node.id,clipIds:(node.data.timeline?.tracks??[]).flatMap(track=>track.clips.map(clip=>clip.id)),media:(node.data.timeline?.tracks??[]).flatMap(track=>track.clips.flatMap(clip=>clip.type==='button'||clip.type==='achievement'?[]:[{id:clip.id,name:clip.name||clip.id,assetId:clip.assetId}]))}))} adoptionScenes={project.graph.nodes.filter(isPlayableSceneNode).map(node=>({id:node.id,title:node.data.title||node.id,endTime:Math.max(0,...(node.data.timeline?.tracks??[]).flatMap(track=>track.clips.map(clip=>clip.startTime+clip.duration)))}))} replacementTargets={project.graph.nodes.filter(isPlayableSceneNode).flatMap(node=>(node.data.timeline?.tracks??[]).flatMap(track=>track.clips.filter(clip=>clip.type==='video').map(clip=>({sceneId:node.id,sceneTitle:node.data.title||node.id,clipId:clip.id,clipName:clip.name||clip.id,duration:clip.duration,startTime:clip.startTime,expectedClip:clip as unknown as Record<string,unknown>,expectedTimeline:node.data.timeline as unknown as Record<string,unknown>,interactionWindows:(node.data.timeline?.tracks??[]).flatMap(other=>other.clips.flatMap(item=>item.type==='button'?[{id:item.id,label:item.label||item.id,startTime:item.startTime,duration:item.duration,activity:item.activity,relatedMediaClipId:item.relatedMediaClipId}]:[]))}))))} onAdopt={async(jobId,sceneId,startTime)=>{
          const current=projectRef.current;if(!current||current.id!==project.id)return false;
          const applied=await run([{type:'generation.insert',jobId,sceneId,startTime}]);
          if(!applied)return false;
          return finishGeneration(current.id,sceneId,'插入');
        }} onReplace={async(jobId,target,shorterPolicy)=>{
          const current=projectRef.current;if(!current||current.id!==project.id)return false;
          const applied=await run([{type:'generation.replace',jobId,sceneId:target.sceneId,clipId:target.clipId,expectedClip:target.expectedClip,expectedTimeline:target.expectedTimeline,shorterPolicy}]);
          if(!applied)return false;
          return finishGeneration(current.id,target.sceneId,'替换');
        }}/></section>}
      </>}
    </WorkspaceFrame>
    {confirmation}
    {savePreview&&actor.id===savePreview.scope.player&&project?.id===savePreview.scope.workId&&String(project.revision)===savePreview.scope.versionId
      ? <RememberPlayer key={JSON.stringify(savePreview.scope)} title={project.title+' · 试玩'} context={savePreview}
          practice={savePreview.program.graph.nodes.some(n=>n.data.timeline?.tracks.some(t=>t.clips.some(c=>c.type==='button'&&c.activity?.version===2&&c.activity.kind==='native')))}
          close={()=>setSavePreview(null)}><Player author={author} componentBase={project?'/api/projects/'+project.id+'/components':undefined}/></RememberPlayer>
      : <Player author={author} componentBase={project?'/api/projects/'+project.id+'/components':undefined}/>}
    <Dialog.Root open={reloadOpen} onOpenChange={value=>{if(!value&&!reloadBusy)setReloadOpen(false);}}><Dialog.Portal><Dialog.Overlay /><Dialog.Content  onCloseAutoFocus={event=>event.preventDefault()}><Dialog.Title>重新载入云端项目</Dialog.Title><Dialog.Description>这会放弃当前页面尚未保存的修改，并载入云端最新版本。请先导出恢复数据；生成任务、候选素材和供应商费用不会因重新载入而删除。</Dialog.Description>{reloadError&&<Notice tone="danger" role="alert" className="error-text">{reloadError}</Notice>}<footer><Button type="button" disabled={reloadBusy} onClick={()=>{setReloadOpen(false);recover();}}>导出恢复数据</Button><Button type="button" disabled={reloadBusy} onClick={()=>setReloadOpen(false)}>继续检查</Button><Button variant="primary" type="button" className="primary" disabled={reloadBusy} onClick={()=>void reloadLatest()}>{reloadBusy?'正在载入…':'放弃本页修改并载入'}</Button></footer></Dialog.Content></Dialog.Portal></Dialog.Root>
    <RecoveryDialog data={recoveryExport} onClose={() => setRecoveryExport(null)} />
    <ImportProjectDialog open={importOpen} onOpenChange={setImportOpen} onImported={async p=>{await navigationRef.current!.go({projectId:p.id,view:'story'},'push',p);await refreshList();}}/>
    <ExternalAgentDialog open={agentOpen} onOpenChange={value=>{setAgentOpen(value);if(!value&&proposalId){setProposalId(null);const url=new URL(window.location.href);url.searchParams.delete('proposal');window.history.replaceState(null,'',url.pathname+url.search+url.hash);}}} proposalId={proposalId} onApplied={()=>{void refreshList().catch(()=>setError('请刷新项目列表。'));
      const current=projectRef.current;
      if(current)void api<CloudProject>('/api/projects/'+current.id).then(next=>{
        if(projectRef.current?.id!==current.id||next.revision<projectRef.current.revision)return;
        if(pending.current||busyRef.current||recoveryPaused.current||useProjectSessionStore.getState().dirty){
          setError('项目已有更新，请先检查本页修改。');return;
        }
        selectProject(next,false);
      }).catch(()=>{if(projectRef.current?.id===current.id)setError('请重新打开项目查看变更。');});}}/>
    <Dialog.Root open={createOpen} onOpenChange={value=>{if(!saving)setCreateOpen(value);}}><Dialog.Portal><Dialog.Overlay  /><Dialog.Content ><Dialog.Title>新建项目</Dialog.Title><Dialog.Description>从一份空白故事画布开始。</Dialog.Description><form onSubmit={async event=>{
      event.preventDefault();
      const title=String(new FormData(event.currentTarget).get('title')??'').trim();
      if(!title){setCreateError('请填写项目名称。');return;}
      if(saving)return;
      setSaving(true);
      setCreateError('');
      try{
        const p=await api<CloudProject>('/api/projects',{method:'POST',body:JSON.stringify({title})});
        setCreateOpen(false);
        await navigationRef.current!.go({projectId:p.id,view:'story'},'push',p);
        await refreshList().catch(()=>setError('项目已创建，项目列表刷新失败。'));
      }catch(e){setCreateError(e instanceof Error?e.message:'创建失败，请重试。');}
      finally{setSaving(false);}
    }}>
      <FormField>项目名称<Input autoFocus name="title" placeholder="给故事起个名字" required maxLength={120}/></FormField>
      {createError&&<Notice>{createError}</Notice>}
      <footer><Dialog.Close asChild><Button type="button" disabled={saving}>取消</Button></Dialog.Close>
        <Button variant="primary" disabled={saving}>{saving?'正在创建…':'创建项目'}</Button>
      </footer>
    </form></Dialog.Content></Dialog.Portal></Dialog.Root>
    {project && menuNode && <SceneDialog registerLeaveGuard={registerSceneGuard} viewerId={actor.id} key={menuNode.id} project={project} node={menuNode} outputId={menuOutputId} saving={saving} onRun={run} onClose={() => { setMenuId(null); setMenuOutputId(null); }} />}

    {project&&refEditing&&<ReferenceDialog key={refEditing.id} project={project} reference={refEditing} fromGeneratedImage={fromGeneratedImage} saving={saving} onRun={run} onGenerateImage={()=>{setRefEditing(null);setFromGeneratedImage(false);void navigate('workshop');}} onClose={()=>{setRefEditing(null);setFromGeneratedImage(false);}}/>}
    </React.Activity>
  </>;
}
