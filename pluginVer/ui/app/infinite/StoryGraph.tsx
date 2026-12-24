import React, { memo } from 'react';
import { Handle, Position, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react';
import { ArrowDownToLine, ArrowUpFromLine, ChevronDown, ChevronRight, Layers, MoreHorizontal, Scan } from 'lucide-react';
import EditorNodeCardBody, { type SceneActions } from '../_components/nodes/EditorNodeCardBody';
import { GROUP_WIDTH, GROUP_HEIGHT, type projectCanvas, type StoryCard, type StoryWire } from './story-layout';

type Panel = ReturnType<typeof projectCanvas>['panels'][number];
type SceneNode = Node<{card: StoryCard; actions: SceneActions; multiple: boolean}, 'scene'>;
export type PanelActions = {
  toggle(id: string): void;
  edit(id: string): void;
  focus(id: string): void;
};
type PanelNode = Node<{ panel: Panel; actions: PanelActions }, 'chapter'>;
export type StoryNode = SceneNode | PanelNode;
export type StoryEdge = Edge<StoryWire, 'route'>;

const Scene = memo(function Scene({ data, selected, isConnectable }: NodeProps<SceneNode>) {
  return <EditorNodeCardBody card={data.card} actions={data.actions} selected={selected} multiple={data.multiple} connectable={isConnectable}/>;
});

const Chapter = memo(function Chapter({id, data}: NodeProps<PanelNode>) {
  const { panel, actions } = data;
  const { group } = panel;
  const toggle = () => actions.toggle(id);
  const summary = String(panel.index).padStart(2, '0');
  const more = <button type="button" className="nodrag" aria-label={group.title + ' 分组设置'} title="改名或解组"
    onClick={event => { event.stopPropagation(); actions.edit(id); }}><MoreHorizontal size={17}/></button>;
  const label = <><b>{summary}</b><strong title={group.title}>{group.title}</strong><span>{panel.items.length} 幕</span></>;
  if (group.open) return <div className="story-frame">
    <Handle type="target" position={Position.Left} isConnectable={false}/>
    <Handle type="source" position={Position.Right} isConnectable={false}/>
    <div className="story-group-handle">
      <button className="story-group-label" type="button" onClick={toggle} title="单击收起 · 拖动整组">{label}</button>
      <button type="button" className="nodrag" aria-label={'适配 ' + group.title} onClick={() => actions.focus(id)}><Scan size={14}/></button>
      {more}
      <button type="button" className="nodrag" onClick={toggle}><ChevronDown size={14}/>收起</button>
    </div>
  </div>;
  return <div className="story-stack">
    <button type="button" className="story-group-handle" aria-label={'展开 ' + group.title + ' ' + panel.items.length + ' 幕'} onClick={toggle}>
      <span><Layers size={17}/>{summary}<i>{panel.items.length} 幕</i></span>
      <strong title={group.title}>{group.title}</strong>
      <span><ArrowDownToLine size={13}/>{panel.entries} 入<ArrowUpFromLine size={13}/>{panel.exits} 出<em>展开 <ChevronRight size={14}/></em></span>
    </button>
    {more}
    <Handle type="target" position={Position.Left} isConnectable={false}/>
    <Handle type="source" position={Position.Right} isConnectable={false}/>
  </div>;
});

// The label is an SVG element in the same non-interactive layer as the path.
// Reverse links loop above the source so a self-return remains visible.
const Route = memo(function Route({ id, sourceX: x, sourceY: y, targetX: tx, targetY: ty, data, source, target }: EdgeProps<StoryEdge>) {
  if (!data) return null;
  const same = source === target;
  const reverse = tx <= x;
  const bend = Math.max(30, Math.abs(tx - x) * .48);
  const middle = (x + tx) / 2;
  const top = same ? Math.min(y, ty) - (y - ty + 105) : (y + ty) / 2;
  const lane = !same && Math.abs(y - ty) < 110 ? Math.min(y, ty) - 99 : top;
  const d = reverse ?
    'M' + x + ',' + y + ' C' + (x + 54) + ',' + y + ' ' + (x + 54) + ',' + lane + ' ' + x + ',' + lane +
    ' H' + tx + ' C' + (tx - 54) + ',' + lane + ' ' + (tx - 54) + ',' + ty + ' ' + tx + ',' + ty :
    'M' + x + ',' + y + ' C' + (x + bend) + ',' + y + ' ' + (tx - bend) + ',' + ty + ' ' + tx + ',' + ty;
  // On folded pairs use the nearest sides, and offset the return independently.
  // Keeping a separate path per direction prevents counts covering each other.
  let [path, labelX, labelY, arrow] = [d, middle, reverse ? lane : (y + ty) / 2,
    'M' + (tx - 10) + ',' + (ty - 3) + ' l6,3 -6,3 z'];
  if (data.count) {
    const from = x - GROUP_WIDTH / 2, to = tx + GROUP_WIDTH / 2;
    const sign = from > to ? -1 : 1;
    const vertical = y < ty ? 1 : -1;
    if (Math.abs(to - from) < GROUP_WIDTH) {
      const ax = from + (data.back ? -34 : 34), ay = y + vertical * GROUP_HEIGHT / 2;
      const bx = to + (data.back ? -34 : 34), by = ty - vertical * GROUP_HEIGHT / 2;
      labelX = (ax + bx) / 2;
      labelY = (ay + by) / 2;
      path = 'M' + ax + ',' + ay + ' C' + ax + ',' + labelY + ' ' + bx + ',' + labelY + ' ' + bx + ',' + by;
      arrow = 'M' + (bx - 3) + ',' + (by - vertical * 10) + ' l3,' + (vertical * 6) + ' 3,' + (-vertical * 6) + ' z';
    } else if (Math.abs(to - from) < GROUP_WIDTH * 2) {
      const ax = from + sign * GROUP_WIDTH / 2, ay = y + (data.back ? 23 : -8);
      const bx = to - sign * GROUP_WIDTH / 2, by = ty + (data.back ? 23 : -8);
      labelX = (ax + bx) / 2;
      labelY = (ay + by) / 2;
      path = 'M' + ax + ',' + ay + ' C' + labelX + ',' + ay + ' ' + labelX + ',' + by + ' ' + bx + ',' + by;
      arrow = 'M' + (bx - sign * 10) + ',' + (by - 3) + ' l' + (sign * 6) + ',3 ' + (-sign * 6) + ',3 z';
    }
  }
  const width = Math.max(26, 14 + String(data.count).length * 8);
  return <g data-route={id} className={'story-wire' + (data.back ? ' back' : '')}>
    <path d={path} className="react-flow__edge-path"/>
    <path d={arrow} fill="currentColor"/>
    {data.count > 0 && <g transform={'translate(' + labelX + ' ' + labelY + ')'}>
      <rect x={-width / 2} y={-11} width={width} height={22} rx={11}/>
      <text textAnchor="middle" dy="0.35em">{data.count}</text>
    </g>}
  </g>;
});

export const nodeTypes = { scene: Scene, chapter: Chapter };
export const edgeTypes = { route: Route };
