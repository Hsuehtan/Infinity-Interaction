import { z } from 'zod';
import { compileNodeTimeline } from '../_features/node-timeline/runtime';
import type { AppNode, AppEdge, OpenFMVGraph, TimelineInteractionClip } from '../_types';
import { getNodeOutputs, type NodeOutput } from '../_utils/timelineOutputEdges';
import { nodeTitle, type Operation } from './model';

export const CARD_WIDTH = 264, GROUP_WIDTH = 228, GROUP_HEIGHT = 116;
type Point = { x: number; y: number };
export type Box = Point & { width: number; height: number };
const pointSchema = z.object({ x: z.number().finite(), y: z.number().finite() });
const memberSchema = pointSchema.extend({ id:z.string() });
const placementSchema = z.object({
  id:z.string(), anchor:pointSchema.optional(), members:z.array(memberSchema),
});
const viewSchema = z.object({
  // Keep deleted slots so renaming, layout, undo and deletion never renumber the other scenes.
  order: z.array(z.string()),
  groups: z.array(z.object({
    id: z.string().startsWith('@group:'),
    title: z.string().min(1).max(120),
    open: z.boolean(),
    members: z.array(memberSchema),
    anchor: pointSchema.optional(),
  })),
  // Project history only knows scene.move. Retain the corresponding local
  // offsets so undo and redo restore the visual arrangement too.
  alignment: z.object({
    before:z.array(memberSchema), after:z.array(memberSchema),
    placement:z.array(placementSchema), applied:z.boolean(), revision:z.number(),
  }).optional(),
  picture: z.boolean(),
  locked: z.array(z.string()).default([]),
  overrides: z.array(z.string()),
});
export type StoryView = z.infer<typeof viewSchema>;
export type StoryGroup = StoryView['groups'][number];
export const viewKey = (project: string, user?: string) => user && project ?
  'ii.story.v1:' + encodeURIComponent(user) + ':' + encodeURIComponent(project) : '';
export function readView(key: string, graph: OpenFMVGraph): StoryView {
  if (key) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const view = viewSchema.parse(JSON.parse(raw));
        const members = view.groups.flatMap(group => group.members.map(member => member.id));
        if (new Set(members).size === members.length && new Set(view.order).size === view.order.length &&
          new Set(view.groups.map(group => group.id)).size === view.groups.length) return view;
      }
    } catch { /* Storage may be unavailable. Keep this session usable. */ }
  }
  return { order: graph.nodes.map(item => item.id), groups: suggestGroups(graph), picture: false, overrides: [], locked: [] };
}
export function shortCodes(nodes: AppNode[], order: string[]) {
  const ids = new Set([...order, ...nodes.map(node => node.id)]);
  return new Map([...ids].map((id, i) => [id, '#' + String(i + 1).padStart(3, '0')]));
}

export function rememberAlignment(view: StoryView, nodes: AppNode[], positions: Map<string,Point>, revision: number): StoryView {
  if (!view.groups.length) return view;
  const before = nodes.map(node => ({ id:node.id, ...node.position }));
  const after = before.map(item => ({ ...item, ...positions.get(item.id) }));
  const placement = view.groups.map(({id,anchor,members}) => ({ id,anchor,members }));
  return {
    ...view,
    groups:view.groups.map(group => ({
      ...group, anchor:undefined, members:group.members.map(item => ({ ...item, ...positions.get(item.id) })),
    })),
    alignment:{ before,after,placement,revision,applied:true },
  };
}

export function restoreAlignment(view:StoryView,nodes:AppNode[],revision:number): StoryView {
  const state = view.alignment;
  if (!state || revision <= state.revision || nodes.length !== state.before.length) return view;
  const expected = state.applied ? state.before : state.after;
  const current = new Map(nodes.map(item => [item.id,item.position]));
  if (!expected.every(item => current.get(item.id)?.x === item.x && current.get(item.id)?.y === item.y)) return view;
  const groups = view.groups.map(group => {
    const base = state.placement.find(item => item.id === group.id);
    if (!base || group.members.length !== base.members.length ||
        !group.members.every((item,i) => item.id === base.members[i].id)) return group;
    return state.applied ? { ...group, anchor:base.anchor, members:base.members } : {
      ...group,anchor:undefined,members:group.members.map(item => ({ ...item, ...current.get(item.id) })),
    };
  });
  return { ...view,groups,alignment:{ ...state, revision, applied:!state.applied } };
}

function byKey<T>(items: T[], key: (item: T) => string) {
  const result = new Map<string, T[]>();
  for (const item of items) {
    const id = key(item);
    if (!result.has(id)) result.set(id, []);
    result.get(id)!.push(item);
  }
  return result;
}

// First visit wins. Cycles, returns and disconnected nodes cannot create extra layers.
export function storyDepth(graph: OpenFMVGraph) {
  const next = byKey(graph.edges, edge => edge.source);
  const known = new Set(graph.nodes.map(node => node.id));
  const depths = new Map<string, number>();
  const first = graph.nodes.find(node => node.data.type === 'start') ?? graph.nodes[0];
  if (first) depths.set(first.id, 0);
  for (const [current, depth] of depths) {
    for (const { target } of next.get(current) ?? []) {
      if (known.has(target) && !depths.has(target)) depths.set(target, depth + 1);
    }
  }
  return depths;
}

export function suggestGroups(graph: OpenFMVGraph) {
  if (graph.nodes.length <= 24) return [];
  const depth = storyDepth(graph);
  const ordered = [...graph.nodes].sort((a, b) => (depth.get(a.id) ?? Infinity) - (depth.get(b.id) ?? Infinity));
  const section = (node: AppNode) => node.data.type === 'end' ? '结局' : nodeTitle(node).split(/[·｜|／]/)[0].trim();
  const similar = byKey(ordered, section);
  // Repeated scene names often identify a stage with parallel variants.
  const stages = byKey(ordered, node => similar.get(section(node))!.length > 1 ? section(node) : '');
  const groups: StoryGroup[] = [];
  function add(title: string, nodes: AppNode[], span: number) {
    for (let i = 0; i < nodes.length; i += span) {
      const list = nodes.slice(i, i + span);
      const first = list[0].type === 'start' ? '开场' : nodeTitle(list[0]);
      const label = title || (list.length > 1 ? first + ' · ' + nodeTitle(list[list.length - 1]) : first);
      groups.push({
        id: '@group:' + groups.length,
        title: (label + (nodes.length > span ? ' ' + (i / span + 1) : '')).slice(0,120),
        members: list.map(node => ({ id: node.id, ...node.position })), open: false,
      });
    }
  }
  if (stages.size < 3 || stages.size > 18 || (stages.get('')?.length ?? 0) > ordered.length / 3) {
    add('', ordered, 15);
  } else {
    for (const [name, list] of stages) add(name, list, 24);
  }
  return groups;
}

// Only ordinary choices can hide an unused default. A pause, a required active
// choice and full routing are all needed. No timed or optional action qualifies.
function waitsForRoute({ activity: a, pauseOnShow }: TimelineInteractionClip) {
  if (!pauseOnShow || a?.version !== 1 || a.targets.length !== 1 || a.cancel?.resume) return false;
  const t = a.targets[0];
  if (t.kind !== 'select' || t.disabled || t.when || (!t.required && !(a.minimum ?? 0))) return false;
  const options = t.options?.filter(o => !o.disabled);
  return options?.length && (!a.exits.some(r => r.resume) ||
    options.every(o => a.exits.some(r => r.when?.field === t.id && r.when?.equals === o.id && !r.resume)));
}

export function outputLabel(output: NodeOutput) {
  if (output.kind === 'default') return '片尾继续';
  if (output.kind === 'timeout') return output.label.includes('超时') ? output.label : output.label + ' · 超时';
  return output.label;
}

export function sceneCards(graph: OpenFMVGraph, view: StoryView) {
  const code = shortCodes(graph.nodes, view.order);
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const incoming = byKey(graph.edges, edge => edge.target);
  const outgoing = byKey(graph.edges, edge => edge.source);
  const outputs = new Map(graph.nodes.map(node => [node.id, getNodeOutputs(node)]));
  const titles = byKey(graph.nodes, nodeTitle);
  const overrides = new Set(view.overrides);
  const locked = new Set(view.locked);
  function route(id: string) {
    const visited = new Set<string>(), labels: string[] = [];
    while (!visited.has(id) && labels.length < 4) {
      visited.add(id);
      const entries = incoming.get(id);
      if (!entries || entries.length !== 1) break;
      const edge = entries[0];
      const output = outputs.get(edge.source)?.find(item => item.id === edge.sourceHandle);
      if (output && output.kind !== 'default') labels.unshift(outputLabel(output));
      id = edge.source;
    }
    return labels;
  }
  const paths = new Map(graph.nodes.map(node => [node.id, route(node.id)]));
  function context(node: AppNode) {
    const entries = incoming.get(node.id) ?? [];
    if (entries.length > 1) return entries.length + ' 条来路';
    const group = titles.get(nodeTitle(node))!;
    if (group.length < 2) return '';
    const path = paths.get(node.id)!;
    for (let n = 1; n <= path.length; n++) {
      const text = path.slice(-n).join(' / ');
      if (!group.some(other => other.id !== node.id && paths.get(other.id)!.slice(-n).join(' / ') === text)) return text;
    }
    return entries[0] ? '来自 ' + (code.get(entries[0].source) ?? '已删除场景') : '';
  }

  return graph.nodes.map(node => {
    const timeline = compileNodeTimeline(node.data.timeline);
    const media = timeline.primaryMediaClip;
    const large = !!media && media.type !== 'audio' && view.picture !== overrides.has(node.id);
    const edges = outgoing.get(node.id) ?? [];
    const rows = outputs.get(node.id)!.flatMap(output => {
      const edge = edges.find(item => item.sourceHandle === output.id);
      if (output.kind === 'default' && !edge && timeline.interactionClips.some(waitsForRoute)) return [];
      const target = edge && nodes.get(edge.target);
      return [{
        id: output.id, label: outputLabel(output), edge: edge?.id,
        target: target ? code.get(target.id)! : edge ? '已失效' : '未连接',
        title: target ? nodeTitle(target) : '', warning: !target,
      }];
    });
    return {
      id: node.id, type: node.data.type, title: nodeTitle(node), number: code.get(node.id)!,
      gameplayMode:node.data.gameplayMode??"native",context: context(node), locked:locked.has(node.id), media, large, duration: timeline.duration, rows,
      ...node.position, width: CARD_WIDTH, height: 76 + rows.length * 33 + (large ? 148 : 0),
    };
  });
}
export type StoryCard = ReturnType<typeof sceneCards>[number];

export function clearSpace(box: Box, others: Box[], gap = 32): Point {
  const nearby = others.filter(item => item.x + item.width + gap > box.x && item.x < box.x + box.width + gap);
  let y = box.y;
  for (const item of nearby.sort((a,b) => a.y - b.y)) {
    if (item.y + item.height + gap > y && item.y < y + box.height + gap) y = item.y + item.height + gap;
  }
  return { x: box.x, y };
}

export function freeScenePosition(cards: Box[], start: Point, height = 109) {
  return clearSpace({ ...start, width: CARD_WIDTH, height }, cards);
}

// Lay out by branch order, then by measured row height in a column. Keep
// disconnected scenes distributed across the available columns.
export function arrangeCards(graph: OpenFMVGraph, cards: StoryCard[], selected: string[] = [], mode: 'arrange'|'align'|'space' = 'arrange') {
  const ids = new Set(selected);
  const chosen = cards.filter(item => !item.locked && (!ids.size || ids.has(item.id)));
  const occupied: Box[] = cards.filter(item => item.locked || (ids.size && !ids.has(item.id)));
  const depth = storyDepth(graph);
  const levels = [...new Set(chosen.map(card => depth.get(card.id)).filter(n => n !== undefined))].sort((a,b) => a - b);
  const origin = ids.size ? { x: Math.min(...chosen.map(c => c.x)), y: Math.min(...chosen.map(c => c.y)) } : { x: 100, y: 100 };
  const result = new Map<string, Point>();
  let row = origin.y;
  const used = new Map<number, number>();
  const columns = Math.max(1, Math.ceil(Math.sqrt(chosen.length)));
  let detached = 0;
  const ordered = mode === 'arrange' ? chosen : [...chosen].sort((a,b) => a.y - b.y || a.x - b.x);
  for (const card of ordered) {
    const level = depth.get(card.id);
    const column = !graph.edges.length || level === undefined ? detached++ % columns : levels.indexOf(level);
    const start = mode === 'arrange'
      ? { x: origin.x + column * (CARD_WIDTH + 96), y: used.get(column) ?? origin.y }
      : { x: mode === 'align' ? origin.x : card.x, y: mode === 'align' ? card.y : row };
    const point = clearSpace({ ...card, ...start }, occupied, 44);
    occupied.push({ ...card, ...point });
    result.set(card.id, point);
    used.set(column, point.y + card.height + 44);
    row = point.y + card.height + 44;
  }
  return result;
}

export function moveCommands(nodes: AppNode[], positions: Map<string, Point>): Operation[] {
  return nodes.flatMap(node => {
    const position = positions.get(node.id);
    if (!position || (node.position.x === position.x && node.position.y === position.y)) return [];
    return [{ type:'scene.move' as const, id:node.id, position }];
  });
}

type GroupBox = Box & { group: StoryGroup; index: number; entries: number; exits: number; items: StoryCard[] };
export type StoryWire = {
  id: string; source: string; target: string; sourceHandle?: string | null;
  count: number; back: boolean;
};

// Projections are reversible. All editor commands and search results still reference
// the original scene IDs and translate a drag into a delta in project coordinates.
export function projectCanvas(cards: StoryCard[], groups: StoryGroup[], edges: AppEdge[], depth: Map<string,number>) {
  const scenes = new Map(cards.map(scene => [scene.id, scene]));
  const membership = new Map<string, string>(), folded = new Map<string,string>();
  const panels: GroupBox[] = [];
  for (const group of groups) {
    const members = group.members.filter(item => scenes.has(item.id));
    if (!members.length) continue;
    const sameLevel = members.every(item => depth.get(item.id) === depth.get(members[0].id));
    const columns = sameLevel ? Math.min(3,Math.ceil(members.length / 6)) : Math.min(3,Math.ceil(Math.sqrt(members.length)));
    const items: StoryCard[] = [];
    let rowY = 0, rowHeight = 0;
    for (const [i, member] of members.entries()) {
      const card = scenes.get(member.id)!;
      membership.set(card.id, group.id);
      if (!group.open) folded.set(card.id, group.id);
      if (i && !(i % columns)) { rowY += rowHeight + 38; rowHeight = 0; }
      rowHeight = Math.max(card.height, rowHeight);
      // Manual groups keep their actual relative positions, suggested chapters use
      // a dense grid plus subsequent edits. Neither changes the document on open.
      const x = group.anchor ? card.x - group.anchor.x : (i % columns) * (CARD_WIDTH + 68) + card.x - member.x;
      const y = group.anchor ? card.y - group.anchor.y : rowY + card.y - member.y;
      items.push({ ...card, ...clearSpace({ ...card, x, y }, items, 22) });
    }
    const x = Math.min(...items.map(item => item.x)), y = Math.min(...items.map(item => item.y));
    const width = Math.max(...items.map(item => item.x + item.width)) - x + 48;
    const height = Math.max(...items.map(item => item.y + item.height)) - y + 86;
    const box = group.open ? { width, height } : { width: GROUP_WIDTH, height: GROUP_HEIGHT };
    panels.push({ group, index: panels.length + 1, entries: 0, exits: 0, x, y, ...box, items });
  }
  const panelMap = new Map(panels.map(panel => [panel.group.id,panel]));
  const visible: StoryCard[] = [];
  const occupied: Box[] = [];
  for (const card of cards) if (!membership.has(card.id)) {
    const item = { ...card, ...clearSpace(card, occupied, 12) };
    visible.push(item);
    occupied.push(item);
  }
  const auto = panels.filter(panel => !panel.group.anchor);
  // Parallel stages share a column. Separate independent rows with a bend
  // so the next stage stays adjacent instead of crossing the whole workspace.
  const columns: GroupBox[][] = [];
  const firstDepth = (panel:GroupBox) => depth.get(panel.items[0].id);
  for (const panel of auto) {
    const previous = columns[columns.length - 1];
    if (previous && previous.length < 3 && firstDepth(panel) !== undefined &&
        firstDepth(panel) === firstDepth(previous[0])) previous.push(panel);
    else columns.push([panel]);
  }
  const span = Math.max(1, Math.ceil(Math.sqrt(columns.length * 2)));
  const columnHeight = (column:GroupBox[]) => column.reduce((sum,item) => sum + item.height + 56,-56);
  const columnWidth = (column:GroupBox[]) => Math.max(...column.map(item => item.width));
  let startY = 100, endX = 100;
  for (let offset = 0; offset < columns.length; offset += span) {
    const row = columns.slice(offset, offset + span);
    const height = Math.max(...row.map(columnHeight));
    const reverse = (offset / span) % 2 === 1;
    const width = row.reduce((sum,col) => sum + columnWidth(col) + 80, -80);
    let x = reverse ? Math.max(100,endX - width) : 100;
    if (reverse) row.reverse();
    for (const col of row) {
      let y = startY + (height > 740 ? 0 : (height - columnHeight(col)) / 2);
      for (const panel of col) {
        panel.x += x + (columnWidth(col) - panel.width) / 2;
        panel.y += y;
        y += panel.height + 56;
      }
      x += columnWidth(col) + 80;
    }
    endX = x - 80;
    startY += height + 108;
  }
  for (const panel of panels) {
    if (panel.group.anchor) { panel.x += panel.group.anchor.x - 24; panel.y += panel.group.anchor.y - 62; }
    Object.assign(panel, clearSpace(panel, occupied, 40));
    occupied.push(panel);
    if (!panel.group.open) continue;
    const left = Math.min(...panel.items.map(item => item.x)), top = Math.min(...panel.items.map(item => item.y));
    for (const item of panel.items) visible.push({ ...item, x: panel.x + 24 + item.x - left, y: panel.y + 62 + item.y - top });
  }

  const order = new Map(cards.map((card,i) => [card.id,i]));
  const wires: StoryWire[] = [];
  const aggregates = new Map<string, StoryWire>();
  for (const edge of edges) {
    const start = scenes.get(edge.source);
    if (!start || !scenes.has(edge.target) || !start.rows.some(row => row.id === edge.sourceHandle)) continue;
    const from = panelMap.get(membership.get(edge.source) ?? '');
    const to = panelMap.get(membership.get(edge.target) ?? '');
    if (from !== to) {
      if (from) from.exits++;
      if (to) to.entries++;
    }
    const source = folded.get(edge.source), target = folded.get(edge.target);
    const sourceDepth = depth.get(edge.source), targetDepth = depth.get(edge.target);
    const back = from && to && from !== to ? from.index > to.index :
      sourceDepth === targetDepth ? order.get(edge.source)! >= order.get(edge.target)! :
        (sourceDepth ?? -1) > (targetDepth ?? Infinity);
    const wire = {
      id: edge.id, source: source ?? edge.source, target: target ?? edge.target,
      sourceHandle: source ? undefined : edge.sourceHandle, back, count: 0,
    };
    if (source && target) {
      if (source === target) continue;
      const key = source + '>' + target;
      const previous = aggregates.get(key);
      if (previous) { previous.count++; continue; }
      const summary = { ...wire, id: '@bundle:' + key, count: 1, back: from!.index > to!.index };
      aggregates.set(key, summary);
      wires.push(summary);
    } else wires.push(wire);
  }
  return { visible, panels, wires, membership, folded };
}
