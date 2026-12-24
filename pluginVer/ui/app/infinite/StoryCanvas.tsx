'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReactFlow, BackgroundVariant, Background, MiniMap, applyNodeChanges, type NodeChange, type ReactFlowInstance, type Viewport } from '@xyflow/react';
import {
  AlignStartVertical, AlignVerticalSpaceAround, ChevronsDownUp, ChevronsUpDown, CircleHelp,
  Film, Frame, Hand, LayoutGrid, Library, LockKeyhole, LockKeyholeOpen, Minus, MousePointer2, Plus, Scan, X,
} from 'lucide-react';
import { Button } from '../_components/ui/button';
import * as Dialog from '../_components/ui/dialog';
import type { CloudProject, Operation } from './model';
import type { SceneActions } from '../_components/nodes/EditorNodeCardBody';
import {
  arrangeCards, freeScenePosition, moveCommands, projectCanvas, readView, rememberAlignment, restoreAlignment, sceneCards,
  storyDepth, suggestGroups, viewKey, type StoryGroup, type StoryView,
} from './story-layout';
import { edgeTypes, nodeTypes, type PanelActions, type StoryEdge, type StoryNode } from './StoryGraph';
import { StoryDialog, StoryFinder } from './StoryTools';
import './story-canvas.css';

function details(id: string, outputId?: string) {
  window.dispatchEvent(outputId ? new CustomEvent('interaction:output-menu', { detail: { nodeId: id, outputId } }) :
    new CustomEvent('interaction:scene-menu', { detail: id }));
}

type Options = { mode:'help'|'group'; group?: StoryGroup };
type Point = { x:number; y:number };
const fitOptions = { maxZoom: 1, padding: 0.16 };
const flip = (ids:string[], id:string) => ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id];

export default function StoryCanvas({ project, viewerId, revealId, disabled, onCommand, onOpen, onViewport, viewport, selectedIds, onSelected, onAssets }: {
  project: CloudProject; viewerId?: string; revealId?: string; disabled: boolean; onCommand: (operations: Operation[]) => Promise<boolean>;
  onOpen: (id: string) => void; viewport?: Viewport; onViewport: (v: Viewport) => void;
  selectedIds: string[]; onSelected: (ids: string[]) => void; onAssets: () => void;
}) {
  const graph = project.graph;
  const key = viewKey(project.id, viewerId);
  const [savedView, setView] = useState<StoryView>(() => readView(key, graph));
  const view = useMemo(() => restoreAlignment(savedView,graph.nodes,project.revision), [savedView,graph.nodes,project.revision]);
  if (view !== savedView) setView(view);
  const [options,setOptions] = useState<Options>();
  const [panMode,setPanMode] = useState(true);
  const [zoom,setZoom] = useState(viewport?.zoom ?? 1);
  const [hovered,highlight] = useState<string>();
  const [message,setMessage] = useState('');
  const [proposal,setProposal] = useState<{ revision:number; positions:Map<string,Point>; camera?:Viewport }>();
  const preview = proposal?.revision === project.revision ? proposal : undefined;
  const [storageError,setStorageError] = useState(false);
  const flow = useRef<ReactFlowInstance<StoryNode,StoryEdge> | null>(null);
  const suppressClick = useRef(0);
  const stage = useRef<HTMLDivElement>(null);
  const cards = useMemo(() => sceneCards(graph, view), [graph, view]);
  const depth = useMemo(() => storyDepth(graph), [graph]);
  const layout = useMemo(() => projectCanvas(
    preview ? cards.map(card => ({ ...card, ...preview.positions.get(card.id) })) : cards,
    view.groups, graph.edges, depth,
  ), [cards, view.groups, graph.edges, depth, preview]);
  const groups = layout.panels.map(panel => panel.group);
  const selectionRef = useRef(selectedIds);
  selectionRef.current = selectedIds;
  const selected = layout.visible.filter(item => selectedIds.includes(item.id));
  const multiple = selected.length > 1;
  const movable = selected.filter(card => !card.locked);
  const allLocked = !movable.length;
  function toggleLock() {
    setView(prev => ({ ...prev, locked:allLocked
      ? prev.locked.filter(id => !selectedIds.includes(id))
      : [...new Set([...prev.locked, ...selectedIds])] }));
  }

  useEffect(() => {
    const ids = new Set(view.order);
    const extra = graph.nodes.filter(node => !ids.has(node.id));
    if (extra.length) {
      setView(prev => ({ ...prev, order:[...new Set([...prev.order, ...extra.map(item => item.id)])] }));
      return;
    }
    if (key) {
      try { localStorage.setItem(key, JSON.stringify(view)); setStorageError(false); }
      catch { setStorageError(true); }
    }
  }, [graph.nodes, key, view]);
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 3400);
    return () => window.clearTimeout(timer);
  }, [message]);

  const fit = useCallback((ids?: string[]) => {
    void flow.current?.fitView({ ...fitOptions, duration: 180, nodes: ids?.map(id => ({ id })) });
  }, []);
  // Wait for a new group projection before looking up a hidden search hit.
  const [focus,setFocus] = useState<string[]>();
  const [ready,setReady] = useState(false);
  const revealed = useRef<string | undefined>(undefined);
  const sceneActions = useMemo<SceneActions>(() => ({
    open: onOpen, details, highlight,
    toggle: id => setView(prev => ({ ...prev, overrides:flip(prev.overrides,id) })),
  }), [onOpen]);
  const panelActions = useMemo<PanelActions>(() => ({
    toggle: id => setView(prev => ({ ...prev, groups:prev.groups.map(group =>
      group.id === id ? { ...group, open:!group.open } : group) })),
    edit: id => setOptions({ mode:'group', group:view.groups.find(group => group.id === id) }),
    focus: id => fit([id]),
  }), [fit, view.groups]);
  const projected = useMemo<StoryNode[]>(() => [
    ...layout.panels.map((panel): StoryNode => ({
      id:panel.group.id, type:'chapter', data:{panel, actions:panelActions},
      position:{x:panel.x, y:panel.y}, width:panel.width, height:panel.height, zIndex:panel.group.open ? -1 : 1,
      className:panel.group.open ? 'story-panel-open' : 'story-panel-closed',
      draggable:panel.items.some(item => item.locked) ? false : undefined,
      dragHandle:'.story-group-handle', selectable:false, connectable:false,
    })),
    ...layout.visible.map((card): StoryNode => ({
      id:card.id, type:'scene', data:{card, actions:sceneActions, multiple},
      position:{ x:card.x, y:card.y }, width:card.width, height:card.height, zIndex:1,
      draggable:card.locked ? false : undefined, dragHandle:'.scene-handle', selected:selectedIds.includes(card.id),
    })),
  ], [layout, panelActions, sceneActions, selectedIds, multiple]);
  const edges = useMemo<StoryEdge[]>(() => layout.wires.map(wire => ({
    id:wire.id, type:'route', data:wire, source:wire.source, target:wire.target, sourceHandle:wire.sourceHandle,
    className:wire.id === hovered ? 'story-highlight' : '', zIndex:wire.id === hovered ? 2 : 0,
    selectable:false, focusable:false, interactionWidth:0,
  })), [layout, hovered]);
  const [nodes,setNodes] = useState(projected);
  const [source,setSource] = useState(projected);
  // Keep nodes and edges on the same projected graph when collapsing a chapter.
  if (source !== projected) { setSource(projected); setNodes(projected); }
  useEffect(() => {
    if (!focus || !stage.current || !flow.current) return;
    const targets = focus.length ? projected.filter(node => focus.includes(node.id)) : projected;
    if (!targets.length) return;
    // Size the new projection directly. Waiting for hundreds of media tiles to
    // be measured by React Flow can leave a stale camera during expand-all.
    const left = Math.min(...targets.map(node => node.position.x));
    const top = Math.min(...targets.map(node => node.position.y));
    const right = Math.max(...targets.map(node => node.position.x + (node.width ?? 0)));
    const bottom = Math.max(...targets.map(node => node.position.y + (node.height ?? 0)));
    const width = stage.current.clientWidth, height = stage.current.clientHeight;
    const scale = Math.max(.025,Math.min(1,(width - 96) / (right - left),(height - 160) / (bottom - top)));
    void flow.current.setViewport({ x:(width - (right + left) * scale) / 2, y:(height - (bottom + top) * scale) / 2, zoom:scale }, { duration:160 });
    setFocus(undefined);
  }, [projected, focus]);
  useEffect(() => {
    const release = () => { if (suppressClick.current === Infinity) suppressClick.current = performance.now() + 250; };
    window.addEventListener('pointerup',release);
    window.addEventListener('pointercancel',release);
    return () => { window.removeEventListener('pointerup',release); window.removeEventListener('pointercancel',release); };
  }, []);
  const select = useCallback((ids:string[]) => {
    if (ids.length === selectionRef.current.length && ids.every(id => selectionRef.current.includes(id))) return;
    selectionRef.current = ids;
    onSelected(ids);
  }, [onSelected]);
  const selectionChanged = useCallback(({nodes:items}:{nodes:StoryNode[]}) => {
    select(items.filter(item => item.type !== 'chapter').map(node => node.id).sort());
  }, [select]);

  useEffect(() => {
    // A return from editing can refer to a folded scene. Honour this hint once,
    // never reopening a chapter the author has since closed or moving an
    // already-visible scene out of the author's saved viewport.
    if (!ready || !revealId || revealed.current === revealId) return;
    revealed.current = revealId;
    const group = layout.folded.get(revealId);
    if (!group) return;
    panelActions.toggle(group);
    select([revealId]);
    setFocus([revealId]);
  }, [ready, revealId, layout.folded, panelActions, select]);

  function locate(id:string) {
    const group = layout.folded.get(id);
    if (group) panelActions.toggle(group);
    if (cards.some(item => item.id === id)) select([id]);
    setFocus([id]);
  }
  function setGroups(items: StoryGroup[], focusIds?: string[]) {
    setOptions(undefined);
    setView(prev => ({ ...prev, groups:items }));
    if (focusIds) setFocus(focusIds);
  }
  function saveGroup(title:string) {
    if (options?.group) {
      setGroups(view.groups.map(group => group.id === options.group?.id ? { ...group, title } : group));
      return;
    }
    if (!selected.length) return;
    const members = graph.nodes.filter(node => selectedIds.includes(node.id) && !layout.folded.has(node.id))
      .map(node => ({ id:node.id, ...node.position }));
    const group: StoryGroup = {
      id:'@group:' + crypto.randomUUID(), open:true, title, members,
      anchor:{ x:Math.min(...members.map(item => item.x)), y:Math.min(...members.map(item => item.y)) },
    };
    const others = view.groups.map(prev => ({ ...prev, members:prev.members.filter(item =>
      !members.some(member => item.id === member.id)) })).filter(prev => prev.members.length);
    setGroups([...others,group], [group.id]);
    select([]);
  }

  function createScene() {
    const first = !graph.nodes.length;
    const id = crypto.randomUUID();
    const origin = { x:100 + graph.nodes.length % 3 * 360, y:100 };
    const position = freeScenePosition([...layout.visible, ...layout.panels, ...cards],origin);
    void onCommand([{type:'scene.create', id, kind:first ? 'start' : 'scene', title:first ? '开始' : '场景 ' + (graph.nodes.length + 1), position}])
      .then(ok => { if (ok) setFocus([id]); });
  }
  async function move(positions:Map<string,Point>) {
    const operations = moveCommands(graph.nodes,positions);
    if (!operations.length) return true;
    if (operations.length > 200) {
      setMessage('一次最多移动 200 幕，请框选较小的区域再整理。');
      setNodes(projected);
      return false;
    }
    if (disabled || !await onCommand(operations)) { setNodes(projected); return false; }
    return true;
  }
  function translate(destinations:Map<string,Point>) {
    const positions = new Map<string,Point>();
    for (const node of projected) {
      const target = destinations.get(node.id);
      if (!target) continue;
      const dx = target.x - node.position.x, dy = target.y - node.position.y;
      const ids = node.type === 'chapter' ? node.data.panel.items.map(item => item.id) : [node.id];
      for (const item of graph.nodes) if (ids.includes(item.id) && !view.locked.includes(item.id)) {
        positions.set(item.id, layout.membership.has(item.id) ? {x:item.position.x + dx, y:item.position.y + dy} : target);
      }
    }
    return positions;
  }
  async function arrange(mode: 'all'|'arrange'|'align'|'space') {
    if (mode !== 'all') {
      const positions = arrangeCards(graph, layout.visible, selected.map(item => item.id), mode);
      const next = translate(positions);
      if (mode === 'arrange') {
        setProposal({ revision:project.revision,positions:next,camera:flow.current?.getViewport() });
        setFocus(selected.map(item => item.id));
      } else if (await move(next)) setFocus(selected.map(item => item.id));
      return;
    }
    const positions = arrangeCards(graph,cards);
    if (!moveCommands(graph.nodes,positions).length) { fit(); return; }
    if (!await move(positions)) return;
    // Rebase only after successful persistence. Stable member identities and open
    // states are preserved and repeated arrangement does not create revisions.
    setView(prev => rememberAlignment(prev,graph.nodes,positions,project.revision + 1));
    setFocus([]);
  }

  function cancelPreview() {
    if (preview?.camera) void flow.current?.setViewport(preview.camera, { duration:150 });
    setProposal(undefined);
  }
  function changeNodes(changes:NodeChange<StoryNode>[]) {
    setNodes(current => {
      const next = applyNodeChanges(changes,current);
      const change = changes.find(item => item.type === 'position' && item.position && layout.panels.some(panel => panel.group.id === item.id));
      if (change?.type !== 'position' || !change.position) return next;
      const prev = projected.find(item => item.id === change.id)!;
      const dx = change.position.x - prev.position.x, dy = change.position.y - prev.position.y;
      const members = new Map(layout.visible.map(item => [item.id,item]));
      return next.map(item => {
        const base = members.get(item.id);
        return base && layout.membership.get(item.id) === change.id ? { ...item, position:{x:base.x + dx,y:base.y + dy} } : item;
      });
    });
  }
  function commitPositions(moved:StoryNode[]) {
    suppressClick.current = performance.now() + 250;
    void move(translate(new Map(moved.map(item => [item.id,item.position]))));
  }
  const startDrag = () => { suppressClick.current = Infinity; };
  const viewMode = (picture:boolean) => setView(prev => ({ ...prev, picture, overrides:[] }));
  const expandAll = (open:boolean) => setGroups(view.groups.map(group => ({...group,open})), []);

  return <div className="canvas-wrap story-canvas" onClickCapture={event => {
    const target = event.target as Element;
    const node = target.closest('.react-flow__node');
    if (!node) return;
    if (performance.now() < suppressClick.current) { event.preventDefault(); event.stopPropagation(); return; }
    if ((event.shiftKey || event.metaKey || event.ctrlKey) && !target.closest('.react-flow__handle,button:not(.story-thumb),input,select,textarea')) {
      const id = node.getAttribute('data-id');
      if (id && !id.startsWith('@group:')) {
        event.preventDefault(); event.stopPropagation(); select(flip(selectedIds,id));
      }
    }
  }}>
    <header className="story-top ii-ui">
      <strong title={project.title}>{project.title || '故事画布'}</strong>
      <span>{groups.length ? groups.length + ' 组 · ' : ''}{cards.length} 幕 · {graph.edges.length} 条连线</span>
      <div role="toolbar" aria-label="画布工具">
        <Button size="sm" variant="ghost" aria-label="素材" onClick={onAssets}><Library/><span>素材</span></Button>
        <Button size="sm" variant="ghost" aria-label={panMode ? '切换框选' : '切换平移'} aria-pressed={panMode} onClick={() => setPanMode(!panMode)}>
          {panMode ? <Hand/> : <MousePointer2/>}<span>{panMode ? '平移' : '框选'}</span>
        </Button>
        <Button size="sm" variant="primary" aria-label="新增场景" disabled={disabled} onClick={createScene}><Plus/><span>新增场景</span></Button>
      </div>
      <Button size="icon" variant="ghost" aria-label="画布帮助" onClick={() => setOptions({mode:'help'})}><CircleHelp/></Button>
    </header>
    <div className="story-stage" ref={stage}>
      <ReactFlow<StoryNode,StoryEdge> nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
        onInit={instance => { flow.current = instance; setZoom(instance.getZoom()); setReady(true); }}
        onNodesChange={changeNodes} onNodeDragStart={startDrag}
        onNodeDragStop={(_,node,moved) => commitPositions(moved.length ? moved : [node])}
        onSelectionDragStart={startDrag} onSelectionDragStop={(_,moved) => commitPositions(moved)}
        onSelectionChange={selectionChanged}
        onConnect={connection => {
          const { source, target, sourceHandle } = connection;
          if (!disabled && source && target && sourceHandle && cards.some(item => item.id === source) && cards.some(item => item.id === target)) {
            void onCommand([{ type:'edge.connect', id:crypto.randomUUID(), source, sourceHandle, target }]);
          }
        }}
        onMove={(_,value) => setZoom(value.zoom)}
        onMoveEnd={(_,value) => onViewport(value)} defaultViewport={viewport} fitView={!viewport} fitViewOptions={fitOptions}
        nodesDraggable={!disabled} nodesConnectable={!disabled} nodesFocusable={false} edgesFocusable={false}
        connectOnClick={false} deleteKeyCode={null} snapToGrid snapGrid={[15,15]} minZoom={0.025} maxZoom={2}
        selectionOnDrag={!panMode} multiSelectionKeyCode={['Meta','Control','Shift']} panOnDrag={panMode ? true : [1,2]}
        panOnScroll zoomOnScroll={false} zoomOnPinch zoomActivationKeyCode={['Meta','Control']}
        selectionKeyCode="Shift" panActivationKeyCode="Space">
        <Background variant={BackgroundVariant.Dots} color="#495a66" gap={24 * Math.max(1,Math.round(.72 / zoom))} size={1.3 / Math.min(1,zoom)}/>
        {!!cards.length && <MiniMap pannable zoomable nodeColor={item => item.selected ? '#ffab6c' : item.type === 'chapter' ? '#397c70' : '#8198a9'}
          nodeBorderRadius={6} maskColor="#0c1119aa" maskStrokeColor="#ffb577" maskStrokeWidth={2} ariaLabel="故事小地图"/>}
      </ReactFlow>

      <StoryFinder groups={groups} cards={cards} locate={locate}/>
      {!!edges.length && <div className="story-legend"><span>前进</span><span>回跳</span></div>}
      {!!selected.length && <div className="story-selection ii-ui" role="toolbar" aria-label="选中场景">
        <span>已选 {selected.length} 幕</span>
        {!multiple && <>
          <Button size="sm" variant="ghost" onClick={() => onOpen(selected[0].id)}>剪辑</Button>
          <Button size="sm" variant="ghost" onClick={() => details(selected[0].id)}>资料</Button>
        </>}
        <Button size="icon" variant="ghost" aria-label="适配选区" onClick={() => fit(selected.map(item => item.id))}><Scan/></Button>
        <Button size="icon" variant="ghost" aria-label={allLocked ? '解锁位置' : '锁定位置'} disabled={disabled} onClick={toggleLock}>
          {allLocked ? <LockKeyholeOpen/> : <LockKeyhole/>}
        </Button>
        {multiple && <>
          <Button size="icon" variant="ghost" aria-label="左对齐" disabled={disabled || movable.length < 2} onClick={() => void arrange('align')}><AlignStartVertical/></Button>
          <Button size="icon" variant="ghost" aria-label="垂直等距" disabled={disabled || movable.length < 3} onClick={() => void arrange('space')}><AlignVerticalSpaceAround/></Button>
          <Button size="sm" variant="ghost" disabled={disabled || allLocked} aria-label="整理选区" onClick={() => void arrange('arrange')}><LayoutGrid/><span>整理选区</span></Button>
          <Button size="sm" variant="primary" disabled={disabled} onClick={() => setOptions({mode:'group'})}><Frame/>编组</Button>
        </>}
        <Button size="icon" variant="ghost" aria-label="清除选择" onClick={() => select([])}><X/></Button>
      </div>}

      {!!cards.length && <div className="story-dock ii-ui" role="toolbar" aria-label="画布视图">
        <div>
          <Button variant="ghost" size="icon" aria-label="缩小" disabled={zoom <= .025} onClick={() => void flow.current?.zoomOut()}><Minus/></Button>
          <Button variant="ghost" size="sm" className="story-zoom" aria-label="恢复 100% 缩放" onClick={() => void flow.current?.zoomTo(1)}>{Math.round(zoom * 100)}%</Button>
          <Button variant="ghost" size="icon" aria-label="放大" disabled={zoom >= 2} onClick={() => void flow.current?.zoomIn()}><Plus/></Button>
        </div>
        <div>
          <Button variant="ghost" size="sm" aria-label="全貌" onClick={() => fit()}><Scan/>全貌</Button>
          <Button variant="ghost" size="sm" aria-label="自动整理" disabled={disabled} onClick={() => void arrange('all')}><LayoutGrid/>整理</Button>
        </div>
        <div>
          <Button variant="ghost" size="sm" aria-pressed={!view.picture} onClick={() => viewMode(false)}>标准</Button>
          <Button variant="ghost" size="sm" aria-pressed={view.picture} onClick={() => viewMode(true)}>看画面</Button>
        </div>
        {!!groups.length && <div>
          <Button variant="ghost" size="sm" aria-label="全部展开" disabled={groups.every(group => group.open)} onClick={() => expandAll(true)}><ChevronsUpDown/><span>全部展开</span></Button>
          <Button variant="ghost" size="sm" aria-label="全部收起" disabled={groups.every(group => !group.open)} onClick={() => expandAll(false)}><ChevronsDownUp/><span>全部收起</span></Button>
        </div>}
      </div>}
      {!cards.length && <div className="canvas-empty ii-ui">
        <Film size={32}/><h2>从第一个场景开始</h2><p>先安排故事，再加入视频和互动。</p>
        <Button variant="primary" disabled={disabled} onClick={createScene}>创建开始场景</Button>
      </div>}
      {(message || storageError) && <p role="status" className="story-message">{message || '浏览器未允许存储，分组仅在本次画布中有效。'}</p>}
      {preview && <Dialog.Root open onOpenChange={open => { if (!open && !disabled) cancelPreview(); }}><Dialog.Portal>
        <Dialog.Content className="story-preview" onInteractOutside={event => event.preventDefault()}>
          <div><Dialog.Title>整理选区预览</Dialog.Title>
            <Dialog.Description>仅调整选中的 {preview.positions.size} 幕，锁定的场景保留原位。</Dialog.Description></div>
          <Button size="sm" disabled={disabled} onClick={cancelPreview}>取消</Button>
          <Button size="sm" variant="primary" disabled={disabled} onClick={async() => {
            if (await move(preview.positions)) setProposal(undefined);
          }}>确认整理</Button>
        </Dialog.Content>
      </Dialog.Portal></Dialog.Root>}
      {options && <StoryDialog {...options} count={selected.length} onClose={() => setOptions(undefined)} onSave={saveGroup}
        onUngroup={() => setGroups(view.groups.filter(group => group.id !== options.group?.id), options.group?.members.map(item => item.id))}
        reset={cards.length > 24 ? () => setGroups(suggestGroups(graph), []) : undefined}/>}
    </div>
  </div>;
}
