import {retainCheckpoints} from './shared/checkpoint-policy';
/** Local persistence boundary for the platform workbench. No runtime address goes in project.json. */
import type { AppNode, NodeTimeline, OpenFMVAsset, TimelineMediaClip } from './app/_types';
import { blankTimeline, nodeTitle, type CloudProject, type Operation, type ProjectDocument } from './app/infinite/model';
import { ensureNodeTimeline, roundTimelineTime } from './app/_features/node-timeline/schema';
import { getNodeOutputIds } from './app/_utils/nodeOutputs';
import { activityRoutes } from './shared/activity';

type LocalAsset = Pick<OpenFMVAsset, 'id' | 'relativePath' | 'type' | 'metadata'> & {
  name?: string;
  duration?: number;
  importedAt?: string;
};
export type LocalProject = ProjectDocument & {
  format: 'ii-local';
  schemaVersion: 1;
  id: string;
  assets: LocalAsset[];
  createdAt?: string;
  updatedAt?: string;
};
export type LocalState = {
  project: LocalProject;
  media: Record<string, {url: string; digest: string; size: number; duration?: number; hasAudio?: boolean; mime?: string}>;
  digest: string;
  revision: string;
  issues: {path: string; message: string; severity: 'warning' | 'error'}[];
  playable: boolean;
};

const epoch = new Date(0).toISOString();
const mediaClip = (c: {type: string}): c is TimelineMediaClip => ['video','image','audio'].includes(c.type);

// Local v1 stores full source length in sourceDuration. The platform editor uses
// this property for the selected span, starting at sourceStart, before retiming.
export function runtimeTimeline(raw: NodeTimeline, paths: Map<string, string>) {
  const timeline = structuredClone(raw);
  let main = timeline.tracks.some(t => t.mediaRole === 'main');
  for (const track of timeline.tracks) {
    const { enabled, disabled } = track as {enabled?: boolean; disabled?: boolean};
    if (enabled === false || disabled) track.hidden = true;
    const type = String(track.type);
    if (type === 'audio' || type === 'overlay') {
      track.type = 'media';
      track.mediaRole = type;
    }
    if (!main && track.type === 'media' && !track.mediaRole && track.clips.some(c => c.type !== 'audio')) {
      track.mediaRole = 'main';
      main = true;
    }
    for (const c of track.clips) {
      if ((c as {disabled?:boolean}).disabled) c.enabled=false;
      if (mediaClip(c)) {
        // ensureNodeTimeline discards empty sources. Keep missing clips editable
        // without allowing a project-provided URL or requesting another file.
        c.src = paths.get(c.assetId ?? '') || 'data:,';
        delete c.poster;
        delete c.playbackId;
        const {sourceSpan} = c as {sourceSpan?: number};
        c.sourceDuration = c.type === 'image' || c.freezeFrameTime !== undefined
          ? undefined : sourceSpan ?? c.duration * (c.playbackRate ?? 1);
      } else if (c.type === 'button') {
        c.label ||= c.name || '请选择';
        c.pauseOnShow ??= c.activity?.version === 1 || c.activity?.mode === 'paused';
      }
    }
  }
  return ensureNodeTimeline(timeline);
}

export function toProject(state: LocalState): CloudProject {
  const raw = structuredClone(state.project);
  const assets = raw.assets.map(a => {
    const file = state.media[a.id];
    const path = file ? new URL(file.url, document.baseURI).href : '';
    const {poster, thumbnail, playbackId, ...metadata} = a.metadata ?? {};
    return {
      id: a.id, type: a.type, path, relativePath: path, name: a.name || a.relativePath.split('/').pop()!,
      importedAt: a.importedAt ?? epoch,
      status: file ? 'ready' : 'failed', error: file ? null : '本地素材缺失或不可读',
      metadata: {
        ...metadata, localDigest:file?.digest, localPath:a.relativePath, missing: !file, size: file?.size, mime: file?.mime,
        duration: file?.duration ?? a.duration, hasAudio: file?.hasAudio ?? metadata.hasAudio,
      },
    };
  });
  const paths = new Map(assets.map(a => [a.id, a.path]));
  for (const node of raw.graph.nodes) {
    if (node.data.timeline) node.data.timeline = runtimeTimeline(node.data.timeline, paths);
  }
  return {
    ...raw, assets, localVersion:state.revision, revision: 1,
    createdAt: raw.createdAt ?? epoch, updatedAt: raw.updatedAt ?? epoch, canUndo: false, canRedo: false,
  };
}

// Compare the edited snapshot against its normalized baseline. This preserves
// Agent extensions and precision while avoiding a write of editor-only defaults.
function changed<T extends object>(raw: T | undefined, before: T | undefined, after: T, skip: string[] = []): T {
  const out = {...raw} as T;
  const fields = new Set([...Object.keys(before ?? {}), ...Object.keys(after)]);
  for (const name of fields) {
    if (skip.includes(name)) continue;
    const key = name as keyof T;
    if (JSON.stringify(before?.[key]) === JSON.stringify(after[key])) continue;
    if (after[key] === undefined) delete out[key];
    else out[key] = after[key];
  }
  return out;
}

function localTimeline(raw: NodeTimeline | undefined, edited: NodeTimeline, lengths: Map<string,number | undefined>) {
  const before = raw && runtimeTimeline(raw, new Map());
  const oldClips = new Map(raw?.tracks.flatMap(t => t.clips.map(c => [c.id, c] as const)));
  const viewClips = new Map(before?.tracks.flatMap(t => t.clips.map(c => [c.id, c] as const)));
  const output = changed(raw, before, edited, ['tracks','subtitleTracks','zoom','playheadTime']);
  output.tracks = edited.tracks.map(track => {
    const old = raw?.tracks.find(t => t.id === track.id);
    const view = before?.tracks.find(t => t.id === track.id);
    const result = changed(old, view, track, ['clips']);
    if (view?.hidden && !track.hidden) {
      const fields = result as {enabled?: boolean; disabled?: boolean};
      delete fields.disabled;
      delete fields.enabled;
    }
    result.clips = track.clips.map(c => {
      const prior = oldClips.get(c.id);
      const view = viewClips.get(c.id);
      const saved = changed(prior, view, c, ['src','poster','playbackId','sourceDuration']);
      if (mediaClip(saved) && mediaClip(c) && c.type !== 'image') {
        const source = saved as TimelineMediaClip & {sourceSpan?: number};
        const same = prior && mediaClip(prior) && prior.assetId === c.assetId;
        const length = lengths.get(c.assetId ?? '');
        if (!same) {
          delete source.sourceDuration;
          if (length !== undefined) source.sourceDuration = length;
        }
        if (!same || !view || c.sourceDuration !== view.sourceDuration || c.duration !== view.duration ||
            !mediaClip(view) || c.playbackRate !== view.playbackRate || c.freezeFrameTime !== view.freezeFrameTime) {
          delete source.sourceSpan;
          const span = c.sourceDuration;
          if (span && c.freezeFrameTime === undefined && span !== roundTimelineTime(c.duration * (c.playbackRate ?? 1)))
            source.sourceSpan = span;
        }
      }
      return saved;
    });
    // Local extensions not represented by a platform clip type stay on disk.
    for (const clip of old?.clips ?? []) if (!viewClips.has(clip.id)) result.clips.push(clip);
    return result;
  });
  const sources=new Set(output.tracks.flatMap(t=>t.clips.filter(c=>c.type==='audio'||c.type==='video').map(c=>c.id)));
  for(const t of edited.subtitleTracks??before?.subtitleTracks??[]){
    const row={...t,clips:t.clips.filter(c=>!c.mediaClipId||sources.has(c.mediaClipId))};
    const index=raw?.tracks.findIndex(track=>track.id===t.id)??-1;
    output.tracks.splice(index<0?output.tracks.length:index,0,row as unknown as NodeTimeline['tracks'][number]);
  }
  return output;
}

// Port of InfiniteInteraction/server/copy-scene.ts. Reuse the platform's ID
// remapping rules. Assets remain shared, immutable local registrations.
export function copyActivityRecords(timeline: AppNode['data']['timeline']) {
  const activities = (timeline?.tracks ?? []).flatMap(track =>
    track.clips.flatMap(c => c.type === 'button' && c.activity ? [c.activity] : []));
  const ids = new Map(activities.map(a => [a.record, crypto.randomUUID()]));
  for (const a of activities) {
    a.record = ids.get(a.record)!;
    if(a.version===2){
      if(a.kind==='component'){
        if(a.reviewOf)a.reviewOf=ids.get(a.reviewOf)??a.reviewOf;
        for(const ref of Object.values(a.inputs ?? {}))ref.record=ids.get(ref.record)??ref.record;
      }
      continue;
    }
    if (a.compareTo) a.compareTo = ids.get(a.compareTo) ?? a.compareTo;
    for (const t of a.targets) if (t.source)
      t.source.record = ids.get(t.source.record) ?? t.source.record;
  }
}

/** Copy editor identities and internal references; immutable project assets remain shared. */
export function copyScene(document: ProjectDocument, source: AppNode, id: string, position: { x: number; y: number }): void {
  const node: AppNode = { id, type: source.data.type === 'start' ? 'scene' : source.data.type, position: { ...position }, data: structuredClone(source.data) };
  node.data = { ...node.data, type: node.type, title: `${nodeTitle(source).slice(0,117)} 副本` } as AppNode['data'];
  copyActivityRecords(node.data.timeline);
  const clips = new Map<string,string>(), groups = new Map<string,string>(), outputs = new Map<string,string>();
  const group = (old: string) => { if (!groups.has(old)) groups.set(old, crypto.randomUUID()); return groups.get(old)!; };
  for (const track of node.data.timeline?.tracks ?? []) for (const clip of track.clips) clips.set(clip.id, crypto.randomUUID());
  for (const track of node.data.timeline?.tracks ?? []) {
    track.id = crypto.randomUUID();
    for (const clip of track.clips) {
      const sub = clip as {mediaClipId?:string};
      if(sub.mediaClipId) sub.mediaClipId=clips.get(sub.mediaClipId)??sub.mediaClipId;
      const oldId = clip.id;
      clip.id = clips.get(oldId)!;
      if (clip.linkGroupId) clip.linkGroupId = group(clip.linkGroupId);
      for (const keyframe of clip.keyframes ?? []) keyframe.id = crypto.randomUUID();
      if (clip.type === 'button') {
        if(clip.activity){

          const a=clip.activity;
          const objects=a.version===1?a.targets.flatMap(t=>[t,...(t.options??[])]):a.kind==='native'?a.targets:[];
          for(const object of objects) for(const key of object.keyframes??[])key.id=crypto.randomUUID();
          for(const r of activityRoutes(clip.activity))outputs.set('activity:'+oldId+':'+r.id,'activity:'+clip.id+':'+r.id);
        }

        if (clip.relatedMediaClipId) clip.relatedMediaClipId = clips.get(clip.relatedMediaClipId) ?? clip.relatedMediaClipId;

      } else if (clip.type === 'audio' && clip.sourceVideoClipId) clip.sourceVideoClipId = clips.get(clip.sourceVideoClipId) ?? clip.sourceVideoClipId;
    }
  }
  if (node.data.timeline) {
    delete node.data.timeline.zoom; delete node.data.timeline.playheadTime;
    for (const bookmark of node.data.timeline.bookmarks ?? []) bookmark.id = crypto.randomUUID();
  }
  const outgoing = document.graph.edges.filter(edge => edge.source === source.id).map(edge => ({
    ...structuredClone(edge), id: crypto.randomUUID(), source: id,
    sourceHandle: outputs.get(edge.sourceHandle ?? '') ?? edge.sourceHandle,
    target: edge.target === source.id ? id : edge.target,
  }));
  document.graph.nodes.push(node);
  document.graph.edges.push(...outgoing);
}

function getNode(doc: ProjectDocument, id: string) {
  const node = doc.graph.nodes.find(n => n.id === id);
  if (!node) throw new Error('场景已变化，请重新选择。');
  return node;
}

// The same scene and edge operations as server/project-commands.ts, applied
// atomically to a local snapshot. The server repeats validation before saving.
function replaceItem<T extends {id:string}>(items:T[],value:T) {
  const index=items.findIndex(item=>item.id===value.id);
  if(index===-1) items.push(value); else items[index]=value;
}
export function applyLocal(raw: LocalProject, operations: Operation[], media: LocalState['media'] = {}): LocalProject {
  const doc = structuredClone(raw);
  const lengths = new Map(doc.assets.map(a => [a.id, media[a.id]?.duration ?? a.duration]));
  const graph = doc.graph;
  for (const operation of structuredClone(operations)) {
    if ((operation.type === 'scene.create' || operation.type === 'scene.copy') &&
        (graph.nodes.length >= 1000 || graph.nodes.some(n => n.id === operation.id)))
      throw new Error('场景数量超限或身份重复。');
    switch (operation.type) {
      case 'checkpoints.set':doc.checkpoints=operation.policy;break;
      case 'reference.upsert': replaceItem(doc.references,operation.reference);break;
      case 'reference.remove': doc.references=doc.references.filter(r=>r.id!==operation.id);break;
      case 'achievement.upsert':
      case 'achievement-component.upsert':
      case 'achievement.remove':
      case 'achievement-component.remove': {
        const sys=doc.achievements??={version:1,definitions:[],components:[]};
        if(operation.type==='achievement.upsert')replaceItem(sys.definitions,operation.definition);
        else if(operation.type==='achievement-component.upsert')replaceItem(sys.components,operation.component);
        else if(operation.type==='achievement.remove')sys.definitions=sys.definitions.filter(x=>x.id!==operation.id);
        else sys.components=sys.components.filter(x=>x.id!==operation.id);
        break;
      }
      case 'project.rename': doc.title = operation.title; break;
      case 'project.settings':
        doc.settings = { ...doc.settings, ratio: operation.ratio, language: operation.language };
        break;
      case 'scene.create':
        graph.nodes.push({ id: operation.id, type: operation.kind, position: operation.position, data: {
          gameplayMode: 'native', type: operation.kind, title: operation.title, bodyText: '',
          timeline: localTimeline(undefined, ensureNodeTimeline(blankTimeline()), lengths),
        } } as AppNode);
        break;
      case 'scene.copy': {
        const source = getNode(doc, operation.sourceId);

        copyScene(doc, source, operation.id, operation.position);
        break;
      }
      case 'scene.gameplay':
        getNode(doc, operation.id).data.gameplayMode=operation.gameplayMode;
        break;
      case 'scene.update': {
        const node = getNode(doc, operation.id);
        node.type = operation.kind;
        node.data = { ...node.data, type: operation.kind, title: operation.title, bodyText: operation.bodyText } as AppNode['data'];
        break;
      }
      case 'scene.delete':
        getNode(doc, operation.id);
        graph.nodes = graph.nodes.filter(n => n.id !== operation.id);
        graph.edges = graph.edges.filter(e => e.target !== operation.id && e.source !== operation.id);
        break;
      case 'scene.move': {
        const node = getNode(doc, operation.id);
        node.position = { ...node.position, ...operation.position };
        break;
      }
      case 'edge.connect': {
        const node = getNode(doc, operation.source);
        getNode(doc, operation.target);
        if (!getNodeOutputIds(node).has(operation.sourceHandle)) throw new Error('故事出口已变化，请重新选择。');
        const previous = graph.edges.find(e => e.source === operation.source && e.sourceHandle === operation.sourceHandle);
        const remaining = graph.edges.filter(e => e !== previous);
        // React Flow composes a UI edge ID from handles containing colons.
        // Local IDs cannot contain handle delimiters.
        const id = operation.id.includes(':') || operation.id.length > 160 ? crypto.randomUUID() : operation.id;
        if (remaining.some(e => e.id === id)) throw new Error('连线身份重复。');
        graph.edges = [...remaining, { ...previous, id, source: operation.source,
          sourceHandle: operation.sourceHandle, target: operation.target }];
        break;
      }
      case 'edge.disconnect':
        graph.edges = graph.edges.filter(e => !(e.source === operation.source && e.sourceHandle === operation.sourceHandle));
        break;
      case 'timeline.replace': {
        const node = getNode(doc, operation.id);
        node.data.timeline = localTimeline(node.data.timeline, operation.timeline as unknown as NodeTimeline, lengths);
        break;
      }
      default: throw new Error('本地工作台不支持此操作。');
    }
  }
  // A deleted or hidden interaction must also retire its stale outgoing links.
  const handles = new Map(graph.nodes.map(n => [n.id, getNodeOutputIds(n)]));
  graph.edges = graph.edges.filter(e => handles.get(e.source)?.has(e.sourceHandle ?? ''));
  if(doc.checkpoints)doc.checkpoints=retainCheckpoints(doc.checkpoints,graph);
  return doc;
}
